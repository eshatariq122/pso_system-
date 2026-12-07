const express = require('express');
const pool = require('../db');
const { handleError } = require('../utils/errors');
const { logActivity } = require('../middleware/permissions');
const { EXPORTABLE } = require('../utils/reportDescriptions');
const { buildWorkbook } = require('../utils/excelMaker');
const { buildPdf } = require('../utils/pdfMaker');

const router = express.Router();

const FORMATS = {
  xlsx: {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    make: buildWorkbook,
  },
  pdf: {
    type: 'application/pdf',
    make: buildPdf,
  },
};

// GET /api/reports/performance/export?format=xlsx&from=2026-11-01&to=2026-11-30
// GET /api/reports/inventory-valuation/export?format=pdf
// Admin-only, because anything not listed in middleware/permissions.js is admin-only.
router.get('/:name/export', async (req, res) => {
  try {
    const report = Object.hasOwn(EXPORTABLE, req.params.name) ? EXPORTABLE[req.params.name] : null;
    if (!report) return res.status(404).json({ error: 'That report cannot be downloaded' });

    const format = String(req.query.format || '').toLowerCase();
    if (!Object.hasOwn(FORMATS, format)) {
      return res.status(400).json({ error: 'Choose a format: xlsx (Excel) or pdf' });
    }

    const now = new Date();
    const { description, fileBase } = await report.build(pool, req.query, now);
    const file = await FORMATS[format].make(description);

    logActivity(req.user.id, `Downloaded the ${report.label} report (${format.toUpperCase()})`, {
      method: 'GET',
      path: req.originalUrl.split('?')[0],
      status: 200,
      ip: req.ip,
    });

    res.set({
      'Content-Type': FORMATS[format].type,
      'Content-Disposition': `attachment; filename="${fileBase}.${format}"`,
      'Content-Length': file.length,
      'Cache-Control': 'no-store',
    });
    res.send(file);
  } catch (err) {
    handleError(res, err);
  }
});

module.exports = router;
