const express = require('express');
const router = express.Router();
const automationController = require('../controllers/automationController');
const { requireAuth, requireAdmin, requireAesAccess } = require('../middleware/authMiddleware');

const setLongTimeout = (req, res, next) => {
    req.setTimeout(600000);
    res.setTimeout(600000);
    next();
};

router.post('/execute', requireAuth, requireAesAccess, setLongTimeout, automationController.executeAutomation);
router.get('/status', requireAuth, requireAesAccess, automationController.getAutomationStatus);
router.get('/frame', requireAuth, requireAesAccess, automationController.getAutomationFrame);
router.post('/unity-execute', requireAuth, requireAdmin, setLongTimeout, automationController.executeUnityAutomation);
router.get('/stream', requireAuth, requireAesAccess, automationController.streamAutomation);
router.post('/diagnostic', requireAuth, requireAdmin, automationController.executeDiagnostic);
router.post('/unity-robot', requireAuth, requireAdmin, automationController.runUnityRobot);
router.get('/pm2-logs', requireAuth, requireAdmin, automationController.getPM2Logs);

// Autogestión segura de credenciales OnBase por dependencia
router.get('/my-onbase-credentials', requireAuth, requireAesAccess, automationController.getMyOnBaseCredentials);
router.put('/my-onbase-credentials', requireAuth, requireAesAccess, automationController.saveMyOnBaseCredentials);

// Rutas de Interacción Manual
router.post('/click', requireAuth, requireAesAccess, automationController.clickActivePage);
router.post('/type', requireAuth, requireAesAccess, automationController.typeActivePage);
router.post('/press-key', requireAuth, requireAesAccess, automationController.pressKeyActivePage);
router.post('/kill', requireAuth, requireAesAccess, automationController.killActiveAutomation);

// Rutas del Bot Verificador Independiente OnBase + Índice Electrónico + Desbloqueo Remoto + Alertas Móvil/PC
router.post('/verify-expedientes', requireAuth, requireAesAccess, setLongTimeout, automationController.verifyExpedientesOnBase);
router.get('/verification-report', requireAuth, requireAesAccess, automationController.getVerificationReport);
router.get('/verification-excel', requireAuth, requireAesAccess, setLongTimeout, automationController.exportVerificationExcel);
router.post('/toggle-auto-verify', requireAuth, requireAdmin, automationController.toggleAutoVerify);
router.post('/unlock-bot', requireAuth, requireAesAccess, automationController.unlockBotSession);
router.post('/skip-verifier-wait', requireAuth, requireAesAccess, automationController.skipVerifierWait);
router.get('/alert-settings', requireAuth, requireAdmin, automationController.getAlertSettings);
router.post('/alert-settings', requireAuth, requireAdmin, automationController.saveAlertSettings);
router.post('/test-alert', requireAuth, requireAdmin, automationController.sendTestAlert);
router.post('/clear-alerts', requireAuth, requireAdmin, automationController.clearSystemAlerts);

module.exports = router;
