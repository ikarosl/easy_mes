-- irreversible
SIGNAL SQLSTATE '45000'
  SET MESSAGE_TEXT = 'Cannot remove role data or restore prior role access without data loss';
