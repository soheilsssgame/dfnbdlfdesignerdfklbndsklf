ALTER TABLE projects
  DROP CONSTRAINT IF EXISTS projects_output_format_check;

ALTER TABLE projects
  ADD CONSTRAINT projects_output_format_check
  CHECK (
    output_format IN (
      'docx',
      'magazine',
      'booklet',
      'presentation',
      'web',
      'social',
      'infographic',
      'custom'
    )
  );
