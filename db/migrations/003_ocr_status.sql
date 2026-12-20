ALTER TABLE assets
  DROP CONSTRAINT IF EXISTS assets_processing_status_check;

ALTER TABLE assets
  ADD CONSTRAINT assets_processing_status_check
  CHECK (processing_status IN (
    'pending',
    'text-ready',
    'template-ready',
    'vision-ready',
    'ocr-unavailable',
    'unsupported',
    'failed'
  ));
