-- Word search over passages (hybrid retrieval, RAG_HYBRID_ENABLED).
--
-- The fts column from 0001 is not used for this: PostgreSQL's parser keeps punctuation inside
-- some tokens ("inv-2041" becomes "inv" and "-2041", "v2.5" stays whole), so a question's words
-- would miss them. hks_words() first turns ASCII punctuation into spaces, so a passage is indexed
-- as plain runs of letters and digits, the same way the application splits a question.
CREATE OR REPLACE FUNCTION hks_words(input text) RETURNS tsvector
  LANGUAGE sql IMMUTABLE PARALLEL SAFE
  RETURN to_tsvector('simple'::regconfig, translate(input, '!"#$%&''()*+,-./:;<=>?@[\]^_`{|}~', repeat(' ', 32)));

CREATE INDEX IF NOT EXISTS document_chunks_words_idx ON document_chunks USING gin (hks_words(search_text));
