const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const QRCode = require('qrcode');
const { body, param, validationResult } = require('express-validator');
const pool = require('../config/db');
const { memberAuth, adminAuth } = require('../middleware/auth');
const { otpHash, generateOtp, sendSms } = require('../services/otpSms');
const audit = require('../utils/audit');

const router = express.Router();

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Invalid input', details: errors.array() });
  next();
}

function sign(type, id, extra = {}) {
  return jwt.sign({ type, sub: id, ...extra }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '12h' });
}

function setSession(res, name, token) {
  res.cookie(name, token, {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === 'true',
    sameSite: process.env.COOKIE_SAMESITE || 'lax',
    maxAge: 12 * 60 * 60 * 1000,
    path: '/'
  });
}

function maskMobile(mobile) {
  return mobile ? `${mobile.slice(0, 2)}****${mobile.slice(-4)}` : '';
}

function deriveQrToken(qrNonce) {
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update(qrNonce).digest('hex');
}

function getPublicFrontendUrl() {
  const configuredUrl = process.env.PUBLIC_FRONTEND_URL
    || (process.env.FRONTEND_URL || 'http://localhost:5173').split(',')[0].trim();
  return configuredUrl.replace(/\/+$/, '');
}

async function notifyMember(memberId, title, message) {
  let smsStatus = 'NOT_REQUESTED';
  let smsError = null;
  const [[member]] = await pool.execute('SELECT mobile FROM members WHERE id=:id', { id: memberId });
  if (member) {
    try {
      await sendSms(member.mobile, message);
      smsStatus = 'SENT';
    } catch (error) {
      smsStatus = 'FAILED';
      smsError = error.message;
    }
  }
  await pool.execute(
    `INSERT INTO notifications (id,member_id,title,message,sms_status,sms_error)
     VALUES (UUID(),:memberId,:title,:message,:smsStatus,:smsError)`,
    { memberId, title, message, smsStatus, smsError }
  );
  return { smsStatus };
}

router.post('/auth/send-otp',
  body('mobile').trim().matches(/^[6-9]\d{9}$/).withMessage('Enter a valid 10-digit mobile number'),
  body('fullName').optional({ values: 'falsy' }).trim().isLength({ min: 2, max: 150 }),
  body('votingLocationName').optional({ values: 'falsy' }).trim().isLength({ min: 2, max: 150 }),
  validate,
  async (req, res, next) => {
    try {
      const mobile = req.body.mobile;
      const [[foundMember]] = await pool.execute(
        'SELECT id,full_name,is_eligible FROM members WHERE mobile=:mobile',
        { mobile }
      );
      if (foundMember && !foundMember.is_eligible) {
        return res.status(403).json({ error: 'This account is not eligible.' });
      }
      if (!foundMember && (!req.body.fullName?.trim() || !req.body.votingLocationName?.trim())) {
        return res.status(409).json({
          code: 'REGISTRATION_REQUIRED',
          error: 'New mobile number: enter your name and voting location name to create an account.'
        });
      }

      const [recent] = await pool.execute(
        `SELECT id,request_window_start,resend_count,expires_at FROM otp_verifications
         WHERE mobile=:mobile ORDER BY created_at DESC LIMIT 1`,
        { mobile }
      );
      const now = new Date();
      let resendCount = 0;
      let windowStart = now;
      if (recent[0]) {
        const row = recent[0];
        const started = new Date(row.request_window_start);
        const windowMinutes = Number(process.env.OTP_MAX_REQUEST_WINDOW_MINUTES || 15);
        if (now.getTime() - started.getTime() < windowMinutes * 60000) {
          resendCount = Number(row.resend_count);
          windowStart = started;
          if (resendCount >= Number(process.env.OTP_MAX_REQUESTS || 5)) {
            return res.status(429).json({ error: 'Too many OTP requests. Please try again later.' });
          }
        }
      }
      const otp = generateOtp();
      const expiryMinutes = Number(process.env.OTP_EXPIRY_MINUTES || 5);
      const expiresAt = new Date(now.getTime() + expiryMinutes * 60000);
      await pool.execute(
        `INSERT INTO otp_verifications
         (id,member_id,mobile,registration_name,registration_voting_location_name,otp_hash,expires_at,attempt_count,resend_count,request_window_start)
         VALUES (UUID(),:memberId,:mobile,:registrationName,:registrationVotingLocationName,:otpHash,:expiresAt,0,:resendCount,:windowStart)`,
        {
          memberId: foundMember?.id || null,
          mobile,
          registrationName: foundMember ? null : req.body.fullName.trim(),
          registrationVotingLocationName: foundMember ? null : req.body.votingLocationName.trim(),
          otpHash: otpHash(otp),
          expiresAt,
          resendCount: resendCount + 1,
          windowStart
        }
      );
      await audit(
        foundMember ? 'MEMBER' : 'SYSTEM',
        foundMember?.id || null,
        'OTP_REQUESTED',
        foundMember ? 'MEMBER' : 'OTP_VERIFICATION',
        foundMember?.id || null,
        null,
        req.ip
      );
      const response = { message: 'OTP sent successfully.' };
      if (process.env.NODE_ENV !== 'production') response.devOtp = otp;
      res.json(response);
    } catch (error) { next(error); }
  });

router.post('/auth/verify-otp',
  body('mobile').trim().matches(/^[6-9]\d{9}$/),
  body('otp').trim().matches(/^\d{6}$/),
  validate,
  async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      const { mobile, otp } = req.body;
      await connection.beginTransaction();
      const [[record]] = await connection.execute(
        `SELECT o.*,m.full_name,m.is_eligible FROM otp_verifications o
         LEFT JOIN members m ON m.id=o.member_id
         WHERE o.mobile=:mobile AND o.verified_at IS NULL
         ORDER BY o.created_at DESC LIMIT 1 FOR UPDATE`,
        { mobile }
      );
      if (!record) {
        await connection.rollback();
        return res.status(400).json({ error: 'No valid OTP request found.' });
      }
      if (record.member_id && !record.is_eligible) {
        await connection.rollback();
        return res.status(403).json({ error: 'Member is not eligible.' });
      }
      if (new Date(record.expires_at).getTime() < Date.now()) {
        await connection.rollback();
        return res.status(400).json({ error: 'OTP has expired.' });
      }
      if (record.attempt_count >= 5) {
        await connection.rollback();
        return res.status(429).json({ error: 'Too many OTP attempts.' });
      }
      if (record.otp_hash !== otpHash(otp)) {
        await connection.execute('UPDATE otp_verifications SET attempt_count=attempt_count+1 WHERE id=:id', { id: record.id });
        await connection.commit();
        return res.status(400).json({ error: 'Invalid OTP.' });
      }
      let memberId = record.member_id;
      if (!memberId) {
        const [[existingMember]] = await connection.execute(
          'SELECT id,is_eligible FROM members WHERE mobile=:mobile FOR UPDATE',
          { mobile }
        );
        if (existingMember) {
          if (!existingMember.is_eligible) {
            await connection.rollback();
            return res.status(403).json({ error: 'Member is not eligible.' });
          }
          memberId = existingMember.id;
        } else {
          if (!record.registration_name || !record.registration_voting_location_name) {
            await connection.rollback();
            return res.status(400).json({ error: 'Registration details were missing. Request a new OTP.' });
          }
          const membershipId = `CGP-2026-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
          await connection.execute(
            `INSERT INTO members
             (id,full_name,mobile,masked_mobile,membership_id,voting_location_name,is_eligible)
             VALUES (UUID(),:fullName,:mobile,:maskedMobile,:membershipId,:votingLocationName,TRUE)`,
            {
              fullName: record.registration_name,
              mobile,
              maskedMobile: maskMobile(mobile),
              membershipId,
              votingLocationName: record.registration_voting_location_name
            }
          );
          const [[createdMember]] = await connection.execute(
            'SELECT id FROM members WHERE mobile=:mobile',
            { mobile }
          );
          memberId = createdMember.id;
        }
      }
      await connection.execute(
        'UPDATE otp_verifications SET member_id=:memberId,verified_at=NOW() WHERE id=:id',
        { memberId, id: record.id }
      );
      await connection.commit();
      setSession(res, 'member_session', sign('member', memberId));
      await audit('MEMBER', memberId, record.member_id ? 'OTP_VERIFIED' : 'MEMBER_REGISTERED', 'MEMBER', memberId, null, req.ip);
      res.json({ message: 'Login successful.' });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  });

router.post('/auth/logout', (req, res) => {
  res.clearCookie('member_session', { path: '/' });
  res.clearCookie('admin_session', { path: '/' });
  res.json({ message: 'Logged out.' });
});

router.get('/auth/me', memberAuth, async (req, res, next) => {
  try {
    const [[member]] = await pool.execute(
      'SELECT id,full_name,membership_id,voting_location_name,masked_mobile FROM members WHERE id=:id',
      { id: req.user.sub }
    );
    res.json({ member: member || null });
  } catch (error) { next(error); }
});

router.get('/members/profile', memberAuth, async (req, res, next) => {
  try {
    const [[member]] = await pool.execute(
      `SELECT id,full_name,membership_id,masked_mobile,voting_location_name,is_eligible
       FROM members WHERE id=:id`,
      { id: req.user.sub }
    );
    res.json({ member });
  } catch (error) { next(error); }
});

router.get('/members/gifts', memberAuth, async (req, res, next) => {
  try {
    const [gifts] = await pool.execute(
      'SELECT id,name,description,image_url FROM gift_catalog WHERE is_active=TRUE ORDER BY sort_order'
    );
    res.json({ gifts });
  } catch (error) { next(error); }
});
router.get('/gifts', memberAuth, async (req, res, next) => {
  try {
    const [gifts] = await pool.execute(
      'SELECT id,name,description,image_url FROM gift_catalog WHERE is_active=TRUE ORDER BY sort_order'
    );
    res.json({ gifts });
  } catch (error) { next(error); }
});

router.post('/gift-requests',
  memberAuth,
  body('giftIds').isArray({ min: 2, max: 2 }),
  validate,
  async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[member]] = await connection.execute(
        'SELECT id,is_eligible FROM members WHERE id=:id FOR UPDATE',
        { id: req.user.sub }
      );
      if (!member || !member.is_eligible) throw Object.assign(new Error('Member is not eligible.'), { status: 403 });
      const giftIds = [...new Set(req.body.giftIds)];
      if (giftIds.length !== 2) throw Object.assign(new Error('Exactly two different gifts must be selected.'), { status: 400 });
      const [existing] = await connection.execute('SELECT id FROM gift_requests WHERE member_id=:id', { id: req.user.sub });
      if (existing.length) throw Object.assign(new Error('A gift request already exists.'), { status: 409 });
      const placeholders = giftIds.map((_, i) => `:gift${i}`).join(',');
      const params = Object.fromEntries(giftIds.map((id, i) => [`gift${i}`, id]));
      const [validGifts] = await connection.execute(
        `SELECT id FROM gift_catalog WHERE is_active=TRUE AND id IN (${placeholders})`,
        params
      );
      if (validGifts.length !== 2) throw Object.assign(new Error('One or more selected gifts are invalid.'), { status: 400 });
      const requestId = crypto.randomUUID();
      await connection.execute(
        `INSERT INTO gift_requests (id,member_id,request_status) VALUES (:id,:memberId,'PENDING')`,
        { id: requestId, memberId: req.user.sub }
      );
      for (const giftId of giftIds) {
        await connection.execute(
          'INSERT INTO gift_request_items (id,gift_request_id,gift_catalog_id) VALUES (UUID(),:requestId,:giftId)',
          { requestId, giftId }
        );
      }
      await connection.execute(
        `INSERT INTO notifications (id,admin_only,title,message) VALUES (UUID(),TRUE,'New gift request','A member submitted a new gift request.')`
      );
      await connection.commit();
      await audit('MEMBER', req.user.sub, 'GIFT_REQUEST_SUBMITTED', 'GIFT_REQUEST', requestId, null, req.ip);
      res.status(201).json({ message: 'Your Christmas gift request has been submitted successfully. Please wait for approval.', requestId });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally {
      connection.release();
    }
  });

router.get('/gift-requests/my-request', memberAuth, async (req, res, next) => {
  try {
    const [[request]] = await pool.execute(
      `      SELECT gr.*,qr.token_hash,qr.qr_nonce,qr.expires_at AS collection_expires_at,
              lr.status AS location_status,lr.location_name,lr.location_key,
              lr.approved_at,cc.contact_name,cc.mobile AS contact_mobile,col.collected_at
       FROM gift_requests gr
       LEFT JOIN qr_tokens qr ON qr.gift_request_id=gr.id
       LEFT JOIN location_requests lr ON lr.gift_request_id=gr.id
       LEFT JOIN collection_contacts cc ON cc.location_request_id=lr.id
       LEFT JOIN gift_collections col ON col.gift_request_id=gr.id
       WHERE gr.member_id=:memberId`,
      { memberId: req.user.sub }
    );
    if (!request) return res.json({ request: null });
    const [items] = await pool.execute(
      `SELECT gc.id,gc.name,gc.description,gc.image_url
       FROM gift_request_items gri JOIN gift_catalog gc ON gc.id=gri.gift_catalog_id
       WHERE gri.gift_request_id=:requestId`,
      { requestId: request.id }
    );
    let qrCode = null;
    if (request.token_hash && request.qr_nonce && !request.collected_at) {
      const rawToken = deriveQrToken(request.qr_nonce);
      const publicUrl = `${getPublicFrontendUrl()}/qr/${rawToken}`;
      qrCode = await QRCode.toDataURL(publicUrl);
    }
    res.json({ request: { ...request, token_hash: undefined, qr_nonce: undefined, items, qrCode } });
  } catch (error) { next(error); }
});

router.get('/gift-requests/my-request/collection-status', memberAuth, async (req, res, next) => {
  try {
    const [[request]] = await pool.execute(
      `SELECT col.collected_at
       FROM gift_requests gr
       LEFT JOIN gift_collections col ON col.gift_request_id=gr.id
       WHERE gr.member_id=:memberId`,
      { memberId: req.user.sub }
    );
    if (!request) return res.status(404).json({ error: 'Gift request not found.' });
    res.json({ collected_at: request.collected_at });
  } catch (error) { next(error); }
});

router.post('/location-requests',
  memberAuth,
  body('locationKey').isIn(['THONDAR_ANI']),
  validate,
  async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const locationNames = {
        THONDAR_ANI: 'Thondar Ani Amaippalar'
      };
      const locationName = locationNames[req.body.locationKey];
      const [[giftRequest]] = await connection.execute(
        `SELECT id,request_status FROM gift_requests WHERE member_id=:memberId FOR UPDATE`,
        { memberId: req.user.sub }
      );
      if (!giftRequest) throw Object.assign(new Error('Submit a gift request before selecting a location.'), { status: 400 });
      if (giftRequest.request_status !== 'APPROVED') throw Object.assign(new Error('Gift request must be approved first.'), { status: 400 });
      const [existing] = await connection.execute('SELECT id FROM location_requests WHERE gift_request_id=:id', { id: giftRequest.id });
      if (existing.length) throw Object.assign(new Error('A location request already exists.'), { status: 409 });
      await connection.execute(
        `INSERT INTO location_requests (id,gift_request_id,location_key,location_name,status)
         VALUES (UUID(),:giftRequestId,:locationKey,:locationName,'PENDING')`,
        { giftRequestId: giftRequest.id, locationKey: req.body.locationKey, locationName }
      );
      await connection.execute(
        `INSERT INTO notifications (id,admin_only,title,message) VALUES (UUID(),TRUE,'New location request','A member selected a gift collection location.')`
      );
      await connection.commit();
      await audit('MEMBER', req.user.sub, 'LOCATION_REQUEST_SUBMITTED', 'GIFT_REQUEST', giftRequest.id, null, req.ip);
      res.status(201).json({ message: 'Please wait for approval.' });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally { connection.release(); }
  });

router.post('/admin/login',
  body('username').trim().notEmpty(),
  body('password').isLength({ min: 8 }),
  validate,
  async (req, res, next) => {
    try {
      if (req.body.username !== (process.env.ADMIN_USERNAME || 'superadmin')) {
        return res.status(401).json({ error: 'Invalid administrator credentials.' });
      }
      let hash = process.env.ADMIN_PASSWORD_HASH;
      if (!hash) {
        if (!process.env.ADMIN_PASSWORD) return res.status(500).json({ error: 'Admin credentials are not configured.' });
        hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
      }
      const valid = await bcrypt.compare(req.body.password, hash);
      if (!valid) return res.status(401).json({ error: 'Invalid administrator credentials.' });
      let [[admin]] = await pool.execute('SELECT id FROM admin_users WHERE username=:username', { username: req.body.username });
      if (!admin) {
        await pool.execute(
          `INSERT INTO admin_users (id,username,password_hash,role,is_active)
           VALUES (UUID(),:username,:passwordHash,'SUPER_ADMIN',TRUE)`,
          { username: req.body.username, passwordHash: hash }
        );
        [[admin]] = await pool.execute('SELECT id FROM admin_users WHERE username=:username', { username: req.body.username });
      }
      setSession(res, 'admin_session', sign('admin', admin.id));
      await audit('SUPER_ADMIN', admin.id, 'ADMIN_LOGIN', 'ADMIN', admin.id, null, req.ip);
      res.json({ message: 'Admin login successful.' });
    } catch (error) { next(error); }
  });

router.get('/admin/dashboard', adminAuth, async (req, res, next) => {
  try {
    const [[stats]] = await pool.execute(`
      SELECT
        (SELECT COUNT(*) FROM members WHERE is_eligible=TRUE) AS eligibleMembers,
        (SELECT COUNT(*) FROM gift_requests) AS totalRequests,
        (SELECT COUNT(*) FROM gift_requests WHERE request_status='PENDING') AS pendingApprovals,
        (SELECT COUNT(*) FROM gift_requests WHERE request_status='APPROVED') AS approvedRequests,
        (SELECT COUNT(*) FROM location_requests WHERE status='PENDING') AS pendingLocations,
        (SELECT COUNT(*) FROM location_requests WHERE status='APPROVED') AS approvedLocations,
        (SELECT COUNT(*) FROM qr_tokens WHERE expires_at IS NOT NULL AND expires_at<NOW() AND is_used=FALSE) AS expiredClaims,
        (SELECT COUNT(*) FROM gift_collections) AS collectedGifts`);
    res.json({ stats });
  } catch (error) { next(error); }
});

router.get('/admin/gift-requests', adminAuth, async (req, res, next) => {
  try {
    const status = ['PENDING','APPROVED','REJECTED'].includes(req.query.status) ? req.query.status : null;
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const offset = (page - 1) * limit;
    let sql = `SELECT gr.id,gr.request_status,gr.gift_id,gr.submitted_at,m.full_name,m.membership_id,
                      m.masked_mobile,m.voting_location_name
               FROM gift_requests gr JOIN members m ON m.id=gr.member_id`;
    const params = {};
    if (status) { sql += ' WHERE gr.request_status=:status'; params.status = status; }
    sql += ' ORDER BY gr.submitted_at DESC LIMIT :limit OFFSET :offset';
    params.limit = limit; params.offset = offset;
    const [requests] = await pool.execute(sql, params);
    for (const request of requests) {
      const [items] = await pool.execute(
        `SELECT gc.id,gc.name FROM gift_request_items gri JOIN gift_catalog gc ON gc.id=gri.gift_catalog_id
         WHERE gri.gift_request_id=:id`,
        { id: request.id }
      );
      request.items = items;
    }
    const [countRows] = await pool.execute(
      status ? 'SELECT COUNT(*) AS count FROM gift_requests WHERE request_status=:status' : 'SELECT COUNT(*) AS count FROM gift_requests',
      status ? { status } : {}
    );
    res.json({ requests, pagination: { page, limit, total: countRows[0].count } });
  } catch (error) { next(error); }
});

router.patch('/admin/gift-requests/:id/approve', adminAuth,
  param('id').isUUID(),
  validate,
  async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[request]] = await connection.execute(
        `SELECT gr.*,m.full_name,m.mobile FROM gift_requests gr JOIN members m ON m.id=gr.member_id
         WHERE gr.id=:id FOR UPDATE`,
        { id: req.params.id }
      );
      if (!request) throw Object.assign(new Error('Gift request not found.'), { status: 404 });
      if (request.request_status !== 'PENDING') throw Object.assign(new Error('Gift request is not pending.'), { status: 409 });
      const giftId = `GIFT-2026-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const qrNonce = crypto.randomBytes(32).toString('hex');
      const rawQrToken = deriveQrToken(qrNonce);
      const tokenHash = crypto.createHash('sha256').update(rawQrToken).digest('hex');
      await connection.execute(
        `UPDATE gift_requests SET request_status='APPROVED',gift_id=:giftId,approved_at=NOW() WHERE id=:id`,
        { giftId, id: request.id }
      );
      await connection.execute(
        `INSERT INTO qr_tokens (id,gift_request_id,token_hash,qr_nonce,is_used) VALUES (UUID(),:requestId,:tokenHash,:qrNonce,FALSE)`,
        { requestId: request.id, tokenHash, qrNonce }
      );
      await connection.commit();
      await notifyMember(request.member_id, 'Gift approved', `Your Christmas gift request has been approved. Your Gift ID is ${giftId}. Please select your collection location.`);
      await audit('SUPER_ADMIN', req.user.sub, 'GIFT_REQUEST_APPROVED', 'GIFT_REQUEST', request.id, { giftId }, req.ip);
      res.json({ message: 'Gift request approved.', giftId });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally { connection.release(); }
  });

router.patch('/admin/gift-requests/:id/reject', adminAuth,
  param('id').isUUID(),
  body('reason').optional().trim().isLength({ max: 255 }),
  validate,
  async (req, res, next) => {
    try {
      const [[request]] = await pool.execute(
        `SELECT gr.member_id FROM gift_requests gr WHERE gr.id=:id`,
        { id: req.params.id }
      );
      if (!request) return res.status(404).json({ error: 'Gift request not found.' });
      const [result] = await pool.execute(
        `UPDATE gift_requests SET request_status='REJECTED',rejection_reason=:reason WHERE id=:id AND request_status='PENDING'`,
        { id: req.params.id, reason: req.body.reason || null }
      );
      if (!result.affectedRows) return res.status(409).json({ error: 'Request not found or already processed.' });
      await notifyMember(request.member_id, 'Gift request rejected', 'Your gift collection request could not be approved. Please contact the authorised administrator.');
      await audit('SUPER_ADMIN', req.user.sub, 'GIFT_REQUEST_REJECTED', 'GIFT_REQUEST', req.params.id, null, req.ip);
      res.json({ message: 'Gift request rejected.' });
    } catch (error) { next(error); }
  });

router.get('/admin/location-requests', adminAuth, async (req, res, next) => {
  try {
    const status = ['PENDING','APPROVED','REJECTED'].includes(req.query.status) ? req.query.status : null;
    let sql = `SELECT lr.id,lr.location_name,lr.location_key,lr.status,lr.approved_at,lr.created_at,
                      gr.gift_id,m.full_name,m.masked_mobile
               FROM location_requests lr JOIN gift_requests gr ON gr.id=lr.gift_request_id
               JOIN members m ON m.id=gr.member_id`;
    const params = {};
    if (status) { sql += ' WHERE lr.status=:status'; params.status = status; }
    sql += ' ORDER BY lr.created_at DESC';
    const [requests] = await pool.execute(sql, params);
    for (const request of requests) {
      const [items] = await pool.execute(
        `SELECT gc.name FROM gift_request_items gri JOIN gift_catalog gc ON gc.id=gri.gift_catalog_id
         JOIN gift_requests gr ON gr.id=gri.gift_request_id JOIN location_requests lr ON lr.gift_request_id=gr.id
         WHERE lr.id=:id`,
        { id: request.id }
      );
      request.items = items;
    }
    res.json({ requests });
  } catch (error) { next(error); }
});

router.patch('/admin/location-requests/:id/approve', adminAuth,
  param('id').isUUID(),
  body('contactName').trim().isLength({ min: 2, max: 150 }),
  body('contactMobile').trim().matches(/^[6-9]\d{9}$/),
  validate,
  async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [[request]] = await connection.execute(
        `SELECT lr.*,gr.member_id,gr.gift_id FROM location_requests lr
         JOIN gift_requests gr ON gr.id=lr.gift_request_id
         WHERE lr.id=:id FOR UPDATE`,
        { id: req.params.id }
      );
      if (!request) throw Object.assign(new Error('Location request not found.'), { status: 404 });
      if (request.status !== 'PENDING') throw Object.assign(new Error('Location request is not pending.'), { status: 409 });
      const approvedAt = new Date();
      const expiresAt = new Date(approvedAt.getTime() + 3 * 60 * 60 * 1000);
      await connection.execute(
        `INSERT INTO collection_contacts (id,location_request_id,contact_name,mobile)
         VALUES (UUID(),:locationId,:contactName,:contactMobile)`,
        { locationId: request.id, contactName: req.body.contactName, contactMobile: req.body.contactMobile }
      );
      await connection.execute(
        `UPDATE location_requests SET status='APPROVED',approved_at=:approvedAt WHERE id=:id`,
        { approvedAt, id: request.id }
      );
      await connection.execute(
        `UPDATE qr_tokens SET expires_at=:expiresAt WHERE gift_request_id=:giftRequestId`,
        { expiresAt, giftRequestId: request.gift_request_id }
      );
      await connection.commit();
      await notifyMember(
        request.member_id,
        'Collection location approved',
        `Your gift collection location has been approved. Location: ${request.location_name}. Collection Contact: ${req.body.contactName}. Mobile: ${req.body.contactMobile}. Your collection validity is three hours from approval.`
      );
      await audit('SUPER_ADMIN', req.user.sub, 'LOCATION_APPROVED', 'LOCATION_REQUEST', request.id, { expiresAt }, req.ip);
      res.json({ message: 'Location approved. QR collection validity is active for three hours.', expiresAt });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally { connection.release(); }
  });

router.patch('/admin/location-requests/:id/reject', adminAuth,
  param('id').isUUID(),
  body('reason').optional().trim().isLength({ max: 255 }),
  validate,
  async (req, res, next) => {
    const [[request]] = await pool.execute(
      `SELECT lr.gift_request_id,gr.member_id FROM location_requests lr JOIN gift_requests gr ON gr.id=lr.gift_request_id
       WHERE lr.id=:id`,
      { id: req.params.id }
    );
    if (!request) return res.status(404).json({ error: 'Location request not found.' });
    const [result] = await pool.execute(
      `UPDATE location_requests SET status='REJECTED',rejection_reason=:reason WHERE id=:id AND status='PENDING'`,
      { id: req.params.id, reason: req.body.reason || null }
    );
    if (!result.affectedRows) return res.status(409).json({ error: 'Location request was already processed.' });
    await notifyMember(request.member_id, 'Collection request rejected', 'Your gift collection request could not be approved. Please contact the authorised administrator.');
    await audit('SUPER_ADMIN', req.user.sub, 'LOCATION_REJECTED', 'LOCATION_REQUEST', req.params.id, null, req.ip);
    res.json({ message: 'Location request rejected.' });
  });

router.get('/qr/:token',
  param('token').isHexadecimal().isLength({ min: 64, max: 64 }),
  validate,
  async (req, res, next) => {
    try {
      const tokenHash = crypto.createHash('sha256').update(req.params.token).digest('hex');
      const [[row]] = await pool.execute(
        `SELECT qr.id AS qr_id,qr.is_used,qr.expires_at,gr.id AS request_id,gr.request_status,gr.gift_id,
                lr.status AS location_status,lr.location_name,lr.approved_at,cc.contact_name,
                cc.mobile AS contact_mobile,m.full_name
         FROM qr_tokens qr JOIN gift_requests gr ON gr.id=qr.gift_request_id
         JOIN members m ON m.id=gr.member_id
         LEFT JOIN location_requests lr ON lr.gift_request_id=gr.id
         LEFT JOIN collection_contacts cc ON cc.location_request_id=lr.id
         WHERE qr.token_hash=:tokenHash`,
        { tokenHash }
      );
      if (!row) return res.status(404).json({ error: 'Invalid QR code.' });
      if (row.request_status !== 'APPROVED') return res.status(409).json({ error: 'Gift approval is required.' });
      if (row.location_status !== 'APPROVED') {
        return res.json({
          confirmed: false,
          memberName: row.full_name,
          giftId: row.gift_id,
          status: 'APPROVED_AWAITING_LOCATION',
          message: 'Your gift is approved. Please select and wait for collection location approval.'
        });
      }
      if (row.is_used) return res.status(409).json({ error: 'This gift has already been collected.' });
      const expired = !row.expires_at || new Date(row.expires_at).getTime() <= Date.now();
      if (expired) {
        await pool.execute('UPDATE qr_tokens SET expired_at=NOW() WHERE id=:id', { id: row.qr_id });
        return res.status(410).json({ error: 'Your collection time has expired.' });
      }
      const [items] = await pool.execute(
        `SELECT gc.name FROM gift_request_items gri JOIN gift_catalog gc ON gc.id=gri.gift_catalog_id
         WHERE gri.gift_request_id=:requestId`,
        { requestId: row.request_id }
      );
      res.json({
        confirmed: true,
        memberName: row.full_name,
        giftId: row.gift_id,
        gifts: items.map(item => item.name),
        location: row.location_name,
        contactName: row.contact_name,
        contactMobile: row.contact_mobile,
        approvedAt: row.approved_at,
        expiresAt: row.expires_at
      });
    } catch (error) { next(error); }
  });

router.post('/admin/qr/verify', adminAuth,
  body('token').isHexadecimal().isLength({ min: 64, max: 64 }),
  validate,
  async (req, res, next) => {
    try {
      const tokenHash = crypto.createHash('sha256').update(req.body.token).digest('hex');
      const [[row]] = await pool.execute(
        `SELECT qr.id AS qr_id,qr.is_used,qr.expires_at,gr.id AS request_id,gr.gift_id,gr.request_status,
                lr.status AS location_status,lr.location_name,lr.approved_at,cc.contact_name,
                cc.mobile AS contact_mobile,m.full_name
         FROM qr_tokens qr JOIN gift_requests gr ON gr.id=qr.gift_request_id
         JOIN members m ON m.id=gr.member_id
         LEFT JOIN location_requests lr ON lr.gift_request_id=gr.id
         LEFT JOIN collection_contacts cc ON cc.location_request_id=lr.id
         WHERE qr.token_hash=:tokenHash`,
        { tokenHash }
      );
      if (!row) return res.status(404).json({ error: 'Invalid QR token.' });
      if (row.request_status !== 'APPROVED') return res.status(409).json({ error: 'Gift request is not approved.' });
      if (row.location_status !== 'APPROVED') return res.status(409).json({ error: 'Collection location is not approved.' });
      if (row.is_used) return res.status(409).json({ error: 'This gift has already been collected.' });
      if (!row.expires_at || new Date(row.expires_at).getTime() <= Date.now()) {
        await pool.execute('UPDATE qr_tokens SET expired_at=NOW() WHERE id=:id', { id: row.qr_id });
        return res.status(410).json({ error: 'Collection validity has expired.' });
      }
      const [items] = await pool.execute(
        `SELECT gc.name FROM gift_request_items gri JOIN gift_catalog gc ON gc.id=gri.gift_catalog_id
         WHERE gri.gift_request_id=:requestId`,
        { requestId: row.request_id }
      );
      res.json({
        memberName: row.full_name,
        giftId: row.gift_id,
        gifts: items.map(item => item.name),
        location: row.location_name,
        contactName: row.contact_name,
        contactMobile: row.contact_mobile,
        approvedAt: row.approved_at,
        expiresAt: row.expires_at
      });
    } catch (error) { next(error); }
  });

router.post('/admin/collections/confirm', adminAuth,
  body('token').isHexadecimal().isLength({ min: 64, max: 64 }),
  validate,
  async (req, res, next) => {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const tokenHash = crypto.createHash('sha256').update(req.body.token).digest('hex');
      const [[row]] = await connection.execute(
        `SELECT qr.id AS qr_id,qr.is_used,qr.expires_at,gr.id AS request_id,gr.member_id,gr.request_status,
                lr.status AS location_status
         FROM qr_tokens qr JOIN gift_requests gr ON gr.id=qr.gift_request_id
         LEFT JOIN location_requests lr ON lr.gift_request_id=gr.id
         WHERE qr.token_hash=:tokenHash FOR UPDATE`,
        { tokenHash }
      );
      if (!row) throw Object.assign(new Error('Invalid QR token.'), { status: 404 });
      if (row.request_status !== 'APPROVED' || row.location_status !== 'APPROVED') {
        throw Object.assign(new Error('Gift and location approval are required.'), { status: 409 });
      }
      if (row.is_used) throw Object.assign(new Error('This gift has already been collected.'), { status: 409 });
      if (!row.expires_at || new Date(row.expires_at).getTime() <= Date.now()) {
        throw Object.assign(new Error('Collection validity has expired.'), { status: 410 });
      }
      await connection.execute(
        `INSERT INTO gift_collections (id,gift_request_id,qr_token_id,collected_by,collected_at)
         VALUES (UUID(),:requestId,:qrId,:adminId,NOW())`,
        { requestId: row.request_id, qrId: row.qr_id, adminId: req.user.sub }
      );
      await connection.execute(
        `UPDATE qr_tokens SET is_used=TRUE,updated_at=NOW() WHERE id=:qrId`,
        { qrId: row.qr_id }
      );
      await connection.commit();
      await notifyMember(row.member_id, 'Gift collected', 'Your Christmas gifts have been collected successfully.');
      await audit('SUPER_ADMIN', req.user.sub, 'GIFT_COLLECTED', 'GIFT_REQUEST', row.request_id, null, req.ip);
      res.json({ message: 'Gift collection confirmed.' });
    } catch (error) {
      await connection.rollback();
      next(error);
    } finally { connection.release(); }
  });

router.get('/notifications', memberAuth, async (req, res, next) => {
  try {
    const [notifications] = await pool.execute(
      `SELECT id,title,message,is_read,created_at FROM notifications
       WHERE member_id=:memberId ORDER BY created_at DESC LIMIT 100`,
      { memberId: req.user.sub }
    );
    res.json({ notifications });
  } catch (error) { next(error); }
});

router.patch('/notifications/:id/read', memberAuth,
  param('id').isUUID(),
  validate,
  async (req, res, next) => {
    const [result] = await pool.execute(
      `UPDATE notifications SET is_read=TRUE,read_at=NOW() WHERE id=:id AND member_id=:memberId`,
      { id: req.params.id, memberId: req.user.sub }
    );
    if (!result.affectedRows) return res.status(404).json({ error: 'Notification not found.' });
    res.json({ message: 'Notification marked as read.' });
  });

router.get('/admin/notifications', adminAuth, async (req, res, next) => {
  try {
    const [notifications] = await pool.execute(
      `SELECT id,title,message,is_read,sms_status,created_at
       FROM notifications WHERE admin_only=TRUE
       ORDER BY created_at DESC LIMIT 200`
    );
    res.json({ notifications });
  } catch (error) { next(error); }
});

router.get('/admin/audit-logs', adminAuth, async (req, res, next) => {
  try {
    const [logs] = await pool.execute(
      `SELECT id,actor_type,actor_id,action,entity_type,entity_id,details_json,ip_address,created_at
       FROM audit_logs ORDER BY created_at DESC LIMIT 500`
    );
    res.json({ logs });
  } catch (error) { next(error); }
});

router.get('/admin/collections', adminAuth, async (req, res, next) => {
  try {
    const [collections] = await pool.execute(
      `SELECT gc.id,gc.collected_at,gr.gift_id,m.full_name,m.membership_id,m.masked_mobile,
              lr.location_name,au.username AS collected_by
       FROM gift_collections gc
       JOIN gift_requests gr ON gr.id=gc.gift_request_id
       JOIN members m ON m.id=gr.member_id
       JOIN admin_users au ON au.id=gc.collected_by
       LEFT JOIN location_requests lr ON lr.gift_request_id=gr.id
       ORDER BY gc.collected_at DESC`
    );
    res.json({ collections });
  } catch (error) { next(error); }
});

router.get('/admin/gift-catalogue', adminAuth, async (req, res, next) => {
  try {
    const [gifts] = await pool.execute(
      'SELECT id,name,description,image_url,is_active,sort_order FROM gift_catalog ORDER BY sort_order'
    );
    res.json({ gifts });
  } catch (error) { next(error); }
});

module.exports = router;
