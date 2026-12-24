const crypto = require('crypto');

function otpHash(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function generateOtp() {
  if (process.env.NODE_ENV !== 'production' && process.env.OTP_DEV_ALWAYS) {
    return String(process.env.OTP_DEV_ALWAYS);
  }
  return String(crypto.randomInt(100000, 1000000));
}

async function sendSms(mobile, message) {
  if ((process.env.SMS_PROVIDER || 'development') === 'development') {
    console.log(`[development SMS] ${mobile}: ${message}`);
    return { status: 'SENT', providerId: null };
  }
  if (!process.env.SMS_API_URL || !process.env.SMS_API_KEY) {
    throw new Error('SMS provider is not configured');
  }
  const response = await fetch(process.env.SMS_API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.SMS_API_KEY}` },
    body: JSON.stringify({ to: mobile, message, sender: process.env.SMS_SENDER || undefined })
  });
  if (!response.ok) throw new Error(`SMS provider returned ${response.status}`);
  return { status: 'SENT', providerId: String((await response.json().catch(() => ({}))).id || '') };
}

module.exports = { otpHash, generateOtp, sendSms };
