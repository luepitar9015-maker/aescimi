const express = require('express');
const router = express.Router();
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/sharepointCustodyController');

router.use(requireAuth, requireAdmin);

router.get('/targets', ctrl.listTargets);
router.post('/targets', ctrl.createTarget);
router.put('/targets/:id', ctrl.updateTarget);

router.post('/targets/:id/auth/start', ctrl.authStart);
router.get('/targets/:id/auth/status', ctrl.authStatus);
router.get('/targets/:id/auth/frame', ctrl.authFrame);
router.post('/targets/:id/auth/credentials', ctrl.authCredentials);
router.post('/targets/:id/auth/click', ctrl.authClick);
router.post('/targets/:id/auth/type', ctrl.authType);
router.post('/targets/:id/auth/press-key', ctrl.authPressKey);
router.post('/targets/:id/auth/resend-mfa', ctrl.authResendMfa);
router.post('/targets/:id/auth/otp', ctrl.authSubmitOtp);
router.post('/targets/:id/auth/reset', ctrl.authReset);
router.post('/targets/:id/auth/close', ctrl.authClose);

router.post('/targets/:id/sync-files', ctrl.startSyncFiles);
router.post('/targets/:id/backup-db', ctrl.startBackupDb);
router.post('/targets/:id/sync-all', ctrl.startSyncAll);
router.get('/targets/:id/job', ctrl.getJobStatus);
router.post('/targets/:id/job/cancel', ctrl.cancelJob);
router.get('/targets/:id/logs', ctrl.getLogs);

module.exports = router;
