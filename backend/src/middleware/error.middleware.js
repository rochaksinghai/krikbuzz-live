export function notFoundHandler(req, res) {
  return res.status(404).json({
    error: 'Route not found',
  });
}

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const status = Number(
    err.statusCode || err.status || 500
  );

  const safeStatus =
    Number.isInteger(status) &&
    status >= 400 &&
    status <= 599
      ? status
      : 500;

  if (safeStatus >= 500) {
    console.error('Internal server error:', err.name);
  }

  return res.status(safeStatus).json({
    error:
      safeStatus >= 500
        ? 'Internal server error'
        : safeStatus === 400
          ? 'Invalid request'
          : 'Request failed',
  });
}