// Local run of Fleche: http://localhost:3200, with its accounts and matches in .localdata (never the committed data folder).
process.env.DATA_DIR ||= '.localdata'; process.env.PORT ||= '3200';
// You are always signed in here, as the owner, so the dev panel is at hand (server.js localOwnerFor: only on this computer, never when hosted).
process.env.LOCAL_OWNER ||= 'Toke'; process.env.OWNER_USERS ||= process.env.LOCAL_OWNER;
await import('../server.js');
