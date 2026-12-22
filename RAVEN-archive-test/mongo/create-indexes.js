// Creates the archive collections and indexes. Safe to run again.
if (db.getName() !== "raven_archive_test") {
  print(`Refusing to run on "${db.getName()}"`);
  quit(1);
}

// one drone in a time range, and the packets around a moment
db.telemetry_packets.createIndex({ droneId: 1, arrivalUtc: 1 });

// list of recordings
db.recordings.createIndex({ droneId: 1, startUtc: 1 });

// packets we could not store (broken JSON, no drone id)
if (!db.getCollectionNames().includes("rejected_packets")) {
  db.createCollection("rejected_packets");
}

print(`${db.getName()}: ${db.getCollectionNames().sort().join(", ")}`);
