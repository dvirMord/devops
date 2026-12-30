# RAVEN devops

Docker setup of the RAVEN services, and how to run the whole system.

| Service | Port | What it does |
|---|---|---|
| uav-manager | 3000 | List of the drones. Connects their video to Wowza and starts the recording |
| lts | 5094, 18080 | Reads live telemetry from Kafka and sends it to the engine |
| synchronizer | 5150 | Finds the telemetry of one video frame |
| mongo-consumer | - | Saves all the telemetry in MongoDB |
| archive-service | 5200 | Old telemetry and recorded videos |

These also have to run, but are not in this compose file: Kafka, Wowza, the three simulator
containers, and MongoDB, which is installed on Windows.

## First setup

1. Clone all the RAVEN repositories next to each other, in one folder.
2. In `RAVEN`, copy `.env.example` to `.env` and fill it in. Never commit `.env`.
3. Start Kafka. It creates the network `kafka_default`, which all the services use.
4. Create the archive database, from the `archive-service` folder:

   ```
   mongosh mongodb://localhost:27017/raven_archive mongo/create-indexes.js
   ```

5. Tell Wowza to report finished recordings. Put this in `conf/Webhooks.json` of Wowza and restart it:

   ```json
   {
     "webhooks": {
       "debugLog": false,
       "source": "raven",
       "filters": [
         {
           "id": "ravenLive",
           "enabled": true,
           "criteria": "vHost.*.app.live.>",
           "targetRef": "archiveService"
         }
       ],
       "targets": [
         {
           "id": "archiveService",
           "url": "http://host.docker.internal:5200/api/archive/v1/recordings/webhook"
         }
       ]
     }
   }
   ```

6. Build and start the services, from the `RAVEN` folder:

   ```
   docker compose up -d --build
   ```

## Start

1. Start the base, and wait about a minute for Wowza:

   ```
   docker start kafka kafka-ui wowza-engine multimedia-simulator telemetry-simulator simulator-proxy
   ```

2. Start all the flights together, with "Start All Devices" in `uavcli`.
   The order of the flights gives each one its Kafka partition, and it must match
   `config/devices.config.json` in uav-manager.
3. Start the services. **The recording starts here**, about 10 GB an hour for 5 drones:

   ```
   docker start uav-manager lts synchronizer mongo-consumer archive-service
   ```

4. Start `raven-geo-engine`.

## Check

| Where | What you should see |
|---|---|
| http://localhost:3000/devices | All the drones |
| http://localhost:8080 | New messages in the partition of each drone |
| http://localhost:5200/api/archive/v1/recordings/status | `isDiskLow` is `false` |
| MongoDB, `raven_archive.telemetry_packets` | The number of documents goes up |

## Stop

Choose "Stop All Devices" in `uavcli`, and then:

```
docker stop uav-manager synchronizer lts archive-service mongo-consumer simulator-proxy telemetry-simulator multimedia-simulator wowza-engine kafka-ui kafka
```

Nothing is deleted. Wowza starts again by itself when Docker restarts.

## Free disk space

Recordings are deleted only by hand. Stop the system first.

1. Delete the `.mp4` files in the Wowza content folder. Keep the `.stream` files.
2. Delete the documents, not the collections, because the indexes are needed:

   ```
   mongosh mongodb://localhost:27017/raven_archive --eval "db.recordings.deleteMany({})"
   ```

Delete the files and the documents together. A file without a document is registered again,
and a document without a file is a recording that cannot be played.
