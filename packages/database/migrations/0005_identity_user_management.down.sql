-- irreversible
SIGNAL SQLSTATE '45000'
  SET MESSAGE_TEXT = 'Cannot remove recorded login times or user management grants without data loss';
