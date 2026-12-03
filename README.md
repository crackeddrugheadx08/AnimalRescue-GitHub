# Animal Rescue

A campus animal-reporting app for posting sightings, marking locations, and coordinating rescues. Browse reports by status, add follow-up sightings, and follow rescue updates in My Reports.

## Run locally

Install Node.js and npm, then run these commands from the project folder:

```sh
npm ci
npm start
```

Open [http://localhost:3000/](http://localhost:3000/). If port 3000 is busy, run `PORT=3005 npm start` and open [http://localhost:3005/](http://localhost:3005/).

The server creates `animal_rescue.db` and `uploads/` in the project folder as needed and applies database migrations at startup. Location pins use Leaflet and OpenStreetMap and require an internet connection to load the map. You can submit a landmark without a pin.

## Approve a rescuer

Have the user sign up and select **Request rescuer access**. From the same project folder, run:

```sh
node grant-rescuer.js person@example.com
```

Replace `person@example.com` with their signup email. If the server uses a custom `ANIMAL_RESCUE_DB` path, pass the same environment variable to the approval command. The approved user can claim an open report and move it through **In Progress** to **Resolved**.
