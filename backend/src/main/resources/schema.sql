-- V1 bootstrap, additive and idempotent. Never drop or rewrite existing user data.
CREATE TABLE IF NOT EXISTS schemaVersion (
  versionNumber INT PRIMARY KEY,
  installedAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS importBatch (
  id CHAR(36) PRIMARY KEY,
  fileName VARCHAR(255) NOT NULL,
  summaryJson JSON NOT NULL,
  createdAt VARCHAR(32) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE TABLE IF NOT EXISTS textDocument (
  id CHAR(36) PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  rowVersion BIGINT NOT NULL DEFAULT 1,
  currentRevisionId CHAR(36) NOT NULL,
  currentSnapshotId CHAR(36) NULL,
  sourceJson JSON NOT NULL,
  createdAt VARCHAR(32) NOT NULL,
  updatedAt VARCHAR(32) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE TABLE IF NOT EXISTS textRevision (
  id CHAR(36) PRIMARY KEY,
  documentId CHAR(36) NOT NULL,
  revisionNumber INT NOT NULL,
  textBody MEDIUMTEXT NOT NULL,
  textHash CHAR(64) NOT NULL,
  createdAt VARCHAR(32) NOT NULL,
  CONSTRAINT revisionDocument FOREIGN KEY (documentId) REFERENCES textDocument(id),
  UNIQUE KEY documentRevision (documentId, revisionNumber)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE TABLE IF NOT EXISTS annotationJob (
  id CHAR(36) PRIMARY KEY,
  documentId CHAR(36) NOT NULL,
  revisionId CHAR(36) NOT NULL,
  previousJobId CHAR(36) NULL,
  provider VARCHAR(40) NOT NULL,
  state VARCHAR(32) NOT NULL,
  requestJson JSON NOT NULL,
  responseJson JSON NULL,
  errorMessage VARCHAR(300) NULL,
  createdAt VARCHAR(32) NOT NULL,
  updatedAt VARCHAR(32) NOT NULL,
  CONSTRAINT jobDocument FOREIGN KEY (documentId) REFERENCES textDocument(id),
  CONSTRAINT jobRevision FOREIGN KEY (revisionId) REFERENCES textRevision(id),
  KEY jobsByDocument (documentId, createdAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE TABLE IF NOT EXISTS annotationSnapshot (
  id CHAR(36) PRIMARY KEY,
  documentId CHAR(36) NOT NULL,
  revisionId CHAR(36) NOT NULL,
  producerKind VARCHAR(16) NOT NULL,
  baseSnapshotId CHAR(36) NULL,
  jobId CHAR(36) NULL,
  layersJson JSON NOT NULL,
  createdAt VARCHAR(32) NOT NULL,
  CONSTRAINT snapshotDocument FOREIGN KEY (documentId) REFERENCES textDocument(id),
  CONSTRAINT snapshotRevision FOREIGN KEY (revisionId) REFERENCES textRevision(id),
  CONSTRAINT snapshotBase FOREIGN KEY (baseSnapshotId) REFERENCES annotationSnapshot(id),
  CONSTRAINT snapshotJob FOREIGN KEY (jobId) REFERENCES annotationJob(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
INSERT IGNORE INTO schemaVersion(versionNumber) VALUES (1);

-- Additive collaboration schema. Existing text and snapshot identities remain unchanged.
CREATE TABLE IF NOT EXISTS workspaceUser (
  id CHAR(36) PRIMARY KEY, username VARCHAR(64) NOT NULL UNIQUE,
  passwordHash VARCHAR(180) NOT NULL, role VARCHAR(16) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE, createdAt VARCHAR(32) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE TABLE IF NOT EXISTS workspaceSession (
  tokenHash CHAR(64) PRIMARY KEY, userId CHAR(36) NOT NULL, expiresAt BIGINT NOT NULL,
  KEY sessionExpiry (expiresAt), FOREIGN KEY (userId) REFERENCES workspaceUser(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE TABLE IF NOT EXISTS annotationAssignment (
  id CHAR(36) PRIMARY KEY, documentId CHAR(36) NOT NULL UNIQUE,
  assigneeId CHAR(36) NOT NULL, reviewerId CHAR(36) NOT NULL,
  state VARCHAR(16) NOT NULL, snapshotId CHAR(36) NULL, reviewNote VARCHAR(1000) NOT NULL DEFAULT '',
  rowVersion BIGINT NOT NULL DEFAULT 1, updatedAt VARCHAR(32) NOT NULL,
  KEY assigneeState (assigneeId,state), KEY reviewerState (reviewerId,state),
  FOREIGN KEY (documentId) REFERENCES textDocument(id),
  FOREIGN KEY (assigneeId) REFERENCES workspaceUser(id), FOREIGN KEY (reviewerId) REFERENCES workspaceUser(id),
  FOREIGN KEY (snapshotId) REFERENCES annotationSnapshot(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE TABLE IF NOT EXISTS assignmentEvent (
  id CHAR(36) PRIMARY KEY, assignmentId CHAR(36) NOT NULL, actorId CHAR(36) NOT NULL,
  fromState VARCHAR(16) NOT NULL, toState VARCHAR(16) NOT NULL, snapshotId CHAR(36) NOT NULL,
  note VARCHAR(1000) NOT NULL, createdAt VARCHAR(32) NOT NULL,
  KEY assignmentHistory (assignmentId,createdAt),
  FOREIGN KEY (assignmentId) REFERENCES annotationAssignment(id), FOREIGN KEY (actorId) REFERENCES workspaceUser(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
INSERT IGNORE INTO schemaVersion(versionNumber) VALUES (2);
