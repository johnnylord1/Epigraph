-- Work and chapter keys used to drop the URL fragment. A source whose addresses differ only in it
-- (`#/titles/100151`) stored every work under `<source>:/`, and every chapter under `<work>|/`.
-- Those rows mix several works, so they cannot be split. They go away with no tombstone: a
-- tombstone would remove a work on the devices. The desktop baseline and the phone's catch-up
-- publish the same works again under keys that keep the fragment.

DELETE FROM v4_records
WHERE domain IN ('comics', 'novels')
  AND entity_type NOT LIKE '%.category'
  AND (
    (instr(entity_key, '|') = 0 AND entity_key LIKE '%:/')
    OR (instr(entity_key, ':/|') > 0 AND instr(entity_key, ':/|') + 2 = instr(entity_key, '|'))
    OR (
      (entity_type LIKE '%.chapter' OR entity_type LIKE '%.bookmark')
      AND substr(entity_key, instr(entity_key, '|')) || '|' LIKE '|/|%'
    )
  );

DELETE FROM v4_change_log
WHERE domain IN ('comics', 'novels')
  AND entity_type NOT LIKE '%.category'
  AND (
    (instr(entity_key, '|') = 0 AND entity_key LIKE '%:/')
    OR (instr(entity_key, ':/|') > 0 AND instr(entity_key, ':/|') + 2 = instr(entity_key, '|'))
    OR (
      (entity_type LIKE '%.chapter' OR entity_type LIKE '%.bookmark')
      AND substr(entity_key, instr(entity_key, '|')) || '|' LIKE '|/|%'
    )
  );
