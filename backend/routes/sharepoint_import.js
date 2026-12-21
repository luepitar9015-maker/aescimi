const express = require('express');
const router = express.Router();
const { requireAuth, requireAdmin } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/sharepointImportController');

const setLongTimeout = (req, res, next) => {
    req.setTimeout(300000);
    res.setTimeout(300000);
    next();
};

router.get('/options', requireAuth, ctrl.getOptions);
router.get('/status', requireAuth, ctrl.getStatus);
router.get('/frame', requireAuth, ctrl.getFrame);

router.post('/scan', requireAuth, setLongTimeout, ctrl.scanLink);
router.post('/execute', requireAuth, ctrl.executeImport);
router.post('/cancel/:jobId', requireAuth, ctrl.cancelJob);
router.get('/report/:jobId', requireAuth, ctrl.downloadReport);

router.post('/auth/credentials', requireAuth, requireAdmin, ctrl.submitCredentials);
router.post('/auth/click', requireAuth, requireAdmin, ctrl.remoteClick);
router.post('/auth/type', requireAuth, requireAdmin, ctrl.remoteType);
router.post('/auth/press-key', requireAuth, requireAdmin, ctrl.remotePressKey);
router.post('/auth/close', requireAuth, requireAdmin, ctrl.closeSession);

module.exports = router;
