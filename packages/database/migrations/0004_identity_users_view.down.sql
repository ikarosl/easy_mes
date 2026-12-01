-- irreversible
SIGNAL SQLSTATE '45000'
  SET MESSAGE_TEXT = 'Cannot distinguish migrated and explicitly assigned user view grants';
