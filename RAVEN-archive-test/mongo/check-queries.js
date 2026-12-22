// Loads 1,000,000 synthetic packets and checks that the archive queries use the indexes.
// The synthetic data stays in the DB, so it can be viewed in Compass. Its ids start with "synthetic/".
if (db.getName() !== "raven_archive_test") {
  print(`Refusing to run on "${db.getName()}"`);
  quit(1);
}

const SYNTHETIC = { _id: /^synthetic\// };
const PACKETS = 1000000;
const BATCH = 10000;
const INTERVAL_MS = 200;
const START = new Date("2026-01-01T00:00:00Z").getTime();
const DRONES = ["synthetic-uav-01", "synthetic-uav-02", "synthetic-uav-03", "synthetic-uav-04"];
const PER_DRONE = PACKETS / DRONES.length;
const SEGMENT_MS = 30 * 60 * 1000;

let failed = 0;

function check(name, ok, details) {
  if (!ok) failed++;
  print(`${ok ? "PASS" : "FAIL"}  ${name}  ${details}`);
}

function stages(plan) {
  return plan ? [plan.stage, ...stages(plan.inputStage)] : [];
}

// expected = number of documents; maxKeys = the most index keys the query may read
function checkQuery(name, cursor, expected, maxKeys) {
  const result = cursor.explain("executionStats");
  const stats = result.executionStats;
  const used = stages(result.queryPlanner.winningPlan);
  const ok = used.includes("IXSCAN") && !used.includes("COLLSCAN") && !used.includes("SORT")
    && stats.nReturned === expected && stats.totalKeysExamined <= maxKeys;
  check(name, ok, `returned ${stats.nReturned}, keys read ${stats.totalKeysExamined}, docs read ${stats.totalDocsExamined}, ${stats.executionTimeMillis} ms, ${used.join("<-")}`);
}

function makePacket(i) {
  const droneNumber = i % DRONES.length;
  const packetNumber = Math.floor(i / DRONES.length);
  const arrival = START + packetNumber * INTERVAL_MS;
  return {
    _id: `synthetic/${droneNumber}/${packetNumber}/${arrival}`,
    droneId: DRONES[droneNumber],
    arrivalUtc: new Date(arrival),
    klvUtc: new Date(START + (packetNumber % 711) * INTERVAL_MS),   // repeats like a looped file
    telemetry: {
      SensorLatitude: 41 + Math.random(), SensorLongitude: -104 - Math.random(), SensorAltitudeMeters: 2900 + Math.random(),
      PlatformHeadingDeg: Math.random() * 360, PlatformPitchDeg: Math.random(), PlatformRollDeg: Math.random(),
      GimbalAzimuthDeg: Math.random() * 360, GimbalElevationDeg: -Math.random() * 90,
      FrameCenterLatitude: 41 + Math.random(), FrameCenterLongitude: -104 - Math.random(), FrameCenterElevation: 1800 + Math.random(),
      HorizontalFovDeg: 3 + Math.random(), VerticalFovDeg: 1 + Math.random(),
    },
    // about the size of the fields a real packet carries on top
    other: { MissionID: "ESRI_Metadata_Collect", PlatformCallSign: "Firebird", filler: "x".repeat(700) },
  };
}

// leftovers of an earlier run of this script only
db.telemetry_packets.deleteMany(SYNTHETIC);
db.recordings.deleteMany(SYNTHETIC);

let started = Date.now();
for (let i = 0; i < PACKETS; i += BATCH) {
  db.telemetry_packets.insertMany(Array.from({ length: BATCH }, (_, k) => makePacket(i + k)), { ordered: false });
}
const seconds = (Date.now() - started) / 1000;
check("load", db.telemetry_packets.countDocuments(SYNTHETIC) === PACKETS, `${PACKETS} packets in ${seconds.toFixed(0)} s`);

const recordings = [];
for (const droneId of DRONES) {
  for (let i = 0; i < 1000; i++) {
    const start = START + i * SEGMENT_MS;
    recordings.push({ _id: `synthetic/${droneId}_${i}.mp4`, droneId, startUtc: new Date(start), endUtc: new Date(start + SEGMENT_MS) });
  }
}
db.recordings.insertMany(recordings);

const drone = DRONES[0];
const middle = START + (PER_DRONE / 2) * INTERVAL_MS;

// 10 minutes = 3000 packets
checkQuery("one drone, 10 minutes",
  db.telemetry_packets.find({ droneId: drone, arrivalUtc: { $gte: new Date(middle), $lt: new Date(middle + 600000) } }).sort({ arrivalUtc: 1 }),
  3000, 3001);

// 70 ms after a packet: neighbours are 70 ms back and 130 ms ahead
const moment = new Date(middle + 70);
const before = { droneId: drone, arrivalUtc: { $lte: moment } };
const after = { droneId: drone, arrivalUtc: { $gt: moment } };
checkQuery("packet before a moment", db.telemetry_packets.find(before).sort({ arrivalUtc: -1 }).limit(1), 1, 2);
checkQuery("packet after a moment", db.telemetry_packets.find(after).sort({ arrivalUtc: 1 }).limit(1), 1, 2);
const b = db.telemetry_packets.find(before).sort({ arrivalUtc: -1 }).limit(1).next();
const a = db.telemetry_packets.find(after).sort({ arrivalUtc: 1 }).limit(1).next();
check("neighbours are the right ones", moment - b.arrivalUtc === 70 && a.arrivalUtc - moment === 130 && a.droneId === drone && b.droneId === drone,
  `${moment - b.arrivalUtc} ms before, ${a.arrivalUtc - moment} ms after`);

// 2 hours that start and end in the middle of a recording = 5 recordings.
// a recording is at most 30 minutes, so nothing older than from - 30 min can overlap
const from = START + 500 * SEGMENT_MS + SEGMENT_MS / 2;
const to = from + 4 * SEGMENT_MS;
checkQuery("recordings in 2 hours",
  db.recordings.find({ droneId: drone, startUtc: { $gt: new Date(from - SEGMENT_MS), $lt: new Date(to) }, endUtc: { $gt: new Date(from) } }).sort({ startUtc: 1 }),
  5, 7);

// the same packet again must be refused, not stored twice
let refused = false;
try { db.telemetry_packets.insertOne(makePacket(0)); } catch (e) { refused = e.code === 11000; }
check("same packet twice is refused", refused && db.telemetry_packets.countDocuments(SYNTHETIC) === PACKETS, "");

const s = db.telemetry_packets.stats();
print(`INFO  average document ${s.avgObjSize} bytes, on disk ${(s.storageSize / 1e6).toFixed(0)} MB, indexes ${(s.totalIndexSize / 1e6).toFixed(0)} MB`);

print(failed === 0 ? "ALL PASSED" : `${failed} FAILED`);
quit(failed === 0 ? 0 : 1);
