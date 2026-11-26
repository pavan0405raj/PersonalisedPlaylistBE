const importerService = require('../services/importerService');
const asyncHandler = require('../utils/asyncHandler');

const getPresets = asyncHandler(async (req, res) => {
  res.json({ success: true, data: importerService.getPresets() });
});

const searchOnline = asyncHandler(async (req, res) => {
  const results = await importerService.searchOnlineSources({
    query: req.query.q || '',
    provider: req.query.provider || 'all',
    categoryId: req.query.categoryId || '',
    limit: Number(req.query.limit) || 12
  });
  res.json({ success: true, data: results });
});

const startImport = asyncHandler(async (req, res) => {
  const job = await importerService.startImportJob({
    items: req.body?.items || [],
    categoryId: req.body?.categoryId,
    playlistId: req.body?.playlistId || null
  });
  res.status(202).json({ success: true, data: job });
});

const listJobs = asyncHandler(async (req, res) => {
  const jobs = await importerService.listImportJobs(Number(req.query.limit) || 15);
  res.json({ success: true, data: jobs });
});

const getJob = asyncHandler(async (req, res) => {
  const job = await importerService.getImportJob(req.params.jobId);
  res.json({ success: true, data: job });
});

const cancelJob = asyncHandler(async (req, res) => {
  const job = await importerService.cancelImportJob(req.params.jobId);
  res.json({ success: true, data: job });
});

const retryJob = asyncHandler(async (req, res) => {
  const job = await importerService.retryImportJob(req.params.jobId);
  res.json({ success: true, data: job });
});

module.exports = {
  getPresets,
  searchOnline,
  startImport,
  listJobs,
  getJob,
  cancelJob,
  retryJob
};

