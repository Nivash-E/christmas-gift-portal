const pool = require('../config/db');

async function audit(actorType, actorId, action, entityType, entityId, details, ipAddress) {
  await pool.execute(
    `INSERT INTO audit_logs (id,actor_type,actor_id,action,entity_type,entity_id,details_json,ip_address)
     VALUES (UUID(),:actorType,:actorId,:action,:entityType,:entityId,:details,:ipAddress)`,
    {
      actorType,
      actorId: actorId || null,
      action,
      entityType,
      entityId: entityId || null,
      details: details ? JSON.stringify(details) : null,
      ipAddress: ipAddress || null
    }
  );
}

module.exports = audit;
