function handleError(res, err) {
  console.error(err);
  switch (err.code) {
    case '23505': return res.status(409).json({ error: 'Duplicate value (name or barcode already exists)' });
    case '23503': return res.status(400).json({ error: 'Invalid reference (for example, category does not exist)' });
    case '23502': return res.status(400).json({ error: 'A required field is missing or empty' });
    case '23514': return res.status(400).json({ error: 'A value is out of range (for example, negative price)' });
    case '22P02': return res.status(400).json({ error: 'A value has the wrong format' });
    default:      return res.status(500).json({ error: 'Server error' });
  }
}

module.exports = { handleError };