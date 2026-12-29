# DevLabsJa location API calls and features

This guide explains which DevLabsJa location call to use, what to send, and how to use the response. Keep the geolocation API key on the server.

## Choose a feature

| Goal | Call |
| --- | --- |
| Search for a business, street or landmark by name | Forward geocoding |
| Find nearby places or roads for a map pin | Reverse geocoding |
| Get a driving route between stops | Point to point route |
| Order a list of stops for one route | Multi stop route |
| Compare travel distance or time across many origins and destinations | Route matrix |
| See an approximate area reachable within a drive time | Isochrone |
| Display the DevLabsJa map background | Map tile service, using its tile key |
| Get the device's current coordinates | Browser geolocation, followed by reverse geocoding if an address is needed |

## 1. Set up and protect the key

Store the geolocation key in the server's environment:

```dotenv
DEVLABSJA_API_KEY=your_geolocation_api_key
```

The `maps.devlabsja.com` tile service uses a separate credential:

```dotenv
DEVLABSJA_TILE_API_KEY=your_map_tile_api_key
```

Keep both keys out of source control and downloaded browser code. The app can call its own server, which adds the key and calls DevLabsJa.

Geolocation and routing requests use the Bearer header:

```http
Authorization: Bearer YOUR_API_KEY
```

Use HTTPS. Do not place the geolocation key in a URL, browser bundle, or frontend `VITE_*` setting.

## 2. Forward geocoding

### When to use it

Call forward geocoding when a customer types a business name, address, street, town or landmark and needs to choose a matching place on the map.

### Request

```http
GET https://devlabsja.com/apiv1/geocode?q=Devon%20House&limit=5
Authorization: Bearer YOUR_API_KEY
```

| Parameter | Required | Use |
| --- | --- | --- |
| `q` | Yes | The address, business or landmark to find |
| `limit` | No | Maximum number of candidate results. Defaults to 5 and supports up to 20. |

### cURL example

```bash
curl -G "https://devlabsja.com/apiv1/geocode" \
  -H "Authorization: Bearer $DEVLABSJA_API_KEY" \
  --data-urlencode "q=Half Way Tree" \
  --data-urlencode "limit=5"
```

### Use the response

The response contains a `results` array. Each candidate can include `name`, `street`, `city`, `parish`, `country`, `latitude`, `longitude` and a `confidence` score.

Show candidates to the customer. When they choose one, use its latitude and longitude for the map pin and the delivery pickup or drop-off. Let them move the pin if the result points to the wrong entrance.

```js
const response = await fetch(searchUrl, {
  headers: { Authorization: `Bearer ${process.env.DEVLABSJA_API_KEY}` },
});
if (!response.ok) throw new Error(`DevLabsJa HTTP ${response.status}`);

const { results } = await response.json();
for (const place of results) {
  console.log(place.name, place.parish, place.latitude, place.longitude);
}
```

## 3. Reverse geocoding

### When to use it

Call reverse geocoding after a customer clicks or drags a map pin, or after they choose to share the device's current position. It returns nearby places and roads that help identify the selected spot.

### Request

```http
GET https://devlabsja.com/apiv1/reverse-geocode?lat=18.0125&lng=-76.7997&radius=3000
Authorization: Bearer YOUR_API_KEY
```

| Parameter | Required | Use |
| --- | --- | --- |
| `lat` | Yes | Latitude, from -90 to 90 |
| `lng` | Yes | Longitude, from -180 to 180 |
| `radius` | No | Nearby search radius in metres. Defaults to 3000 and can be at most 20000. |

### cURL example

```bash
curl -G "https://devlabsja.com/apiv1/reverse-geocode" \
  -H "Authorization: Bearer $DEVLABSJA_API_KEY" \
  --data-urlencode "lat=18.0125" \
  --data-urlencode "lng=-76.7997" \
  --data-urlencode "radius=3000"
```

### Use the response

A successful response includes a status, the searched center and a `results` array. Nearby results can include `name`, `street`, `city`, `category`, `latitude`, `longitude` and `distanceMeters`.

Use results as address suggestions. Keep the original pin coordinates because the nearest result might be a nearby road or building instead of the exact entrance.

## 4. Browser device location

Browser geolocation gives the app a device coordinate after the user grants permission. It does not require the DevLabsJa key. If the app needs a readable nearby address, send the returned coordinates to the reverse-geocode call from the server.

Tell the customer that coordinates will be sent to DevLabsJa for nearby-place lookup before requesting device location. Offer manual search or map pin placement if permission is denied.

## 5. Point to point road route

### When to use it

Call this endpoint to get driving distance, duration and road geometry between a pickup and a drop-off.

### Request

```http
GET https://devlabsja.com/apiv1/route?start_lat=18.0125&start_lng=-76.7997&end_lat=17.9714&end_lng=-76.7936
Authorization: Bearer YOUR_API_KEY
```

Required parameters are `start_lat`, `start_lng`, `end_lat` and `end_lng`. Optional parameters include `costing` with `auto`, `bicycle` or `pedestrian`, and `avoid_tolls=true` or `avoid_highways=true`.

Use the returned distance, duration and geometry to show the proposed journey. These are routing estimates and do not represent live traffic or a courier's live position.

## 6. Optimize a route with multiple stops

### When to use it

Use the multi-stop endpoint when a courier has multiple pickups or deliveries and the app should suggest an efficient visiting order.

### Request

```http
POST https://devlabsja.com/apiv1/route/multi
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```

```json
{
  "waypoints": [
    { "latitude": 18.0125, "longitude": -76.7997 },
    { "latitude": 17.9714, "longitude": -76.7936 },
    { "latitude": 18.0147, "longitude": -76.7899 }
  ],
  "optimize": true,
  "roundTrip": false
}
```

There must be 2 to 30 waypoints.

| Option | Use |
| --- | --- |
| `waypoints` | Stops in their current order. Each item uses `latitude` and `longitude`. |
| `optimize` | Set `true` to calculate a suggested visit order. Set `false` to preserve the submitted order. |
| `roundTrip` | Set `true` to return to the start. |
| `fixEnd` | Optional. Set `true` if the last submitted waypoint must remain the final stop. |

### Use the response

The response can include:

* `waypointOrder` and `orderedWaypoints` for the calculated stop sequence
* `geojson` for drawing the driving path on a map
* `totalDistanceMeters` and `totalDurationSeconds` for the route summary
* `legs` for distance and duration between stops
* `navigationCues` and step details for turn prompts

Keep the submitted stop list so the indices in `waypointOrder` can be mapped back to the right stop labels. Validate coordinates, order indices and route geometry before drawing or dispatching.

The current map tester includes five sample Kingston stops, an optimization switch, a round-trip option, a route line, numbered pins and a simulated vehicle. Its animation follows the returned road geometry. It is not live tracking.

## 7. Route matrix

### When to use it

Use a matrix to compare drive distance or time from one or more courier locations to one or more candidate jobs.

### Request

```http
POST https://devlabsja.com/apiv1/route/matrix
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```

```json
{
  "sources": [{ "latitude": 18.0125, "longitude": -76.7997 }],
  "targets": [{ "latitude": 17.9714, "longitude": -76.7936 }],
  "costing": "auto",
  "units": "kilometers"
}
```

Send at least one source and one target. Use matrix results to compare options. Confirm exact response field names and handle unavailable routes according to the provider's response.

## 8. Isochrone

### When to use it

Use an isochrone when the app needs to show an approximate area reachable from a location within selected drive times. This can help show a restaurant's service area or a courier's dispatch coverage.

### Request

```http
POST https://devlabsja.com/apiv1/route/isochrone
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```

```json
{
  "center": { "latitude": 18.0125, "longitude": -76.7997 },
  "contours": [
    { "time": 5, "color": "00ff00" },
    { "time": 10, "color": "ffff00" },
    { "time": 15, "color": "ff0000" }
  ],
  "costing": "auto"
}
```

The response contains GeoJSON polygons for the requested time contours. Display the polygon as an estimate. It is not a guarantee that a courier can reach every point in the area within that time.

## 9. Map tiles

The current tester loads DevLabsJa vector tiles from the separate `maps.devlabsja.com` host and displays them using MapLibre with a Protomaps light style.

Keep the tile key on the local server. The server retrieves TileJSON and proxies vector tile requests to the map host. The browser receives only the local proxy URL. The geolocation key returned HTTP 401 when tested against this tile host, while the separately supplied tile key returned TileJSON successfully.

If the map is blank:

1. Confirm the tile key is configured separately from the geolocation key.
2. Check that the server can retrieve `https://maps.devlabsja.com/api` using the tile key.
3. Check the browser map status and local server response for tile failures.
4. Preserve the provider and OpenStreetMap attribution supplied with the style.

## 10. Errors and practical handling

| Result | What to do |
| --- | --- |
| HTTP 401 | Check that the key is valid and belongs to this API. Confirm you have not used the map tile key for a geolocation call. |
| HTTP 429 | Slow request bursts and check the key's quota. |
| Empty `results` | Ask the customer to refine the place name or choose a map pin. |
| Timeout or network failure | Show a retry option and let the customer enter or pin the address manually. |
| Coordinates outside range | Reject them before calling the API. |
| Several nearby reverse results | Show nearby options and let the customer confirm the intended entrance. |

Keep responses within the application workflow. Avoid sending a key or full customer address to logs. Rate-limit public application endpoints, set a request timeout and only save location fields needed for the delivery.

## Documentation

[DevLabsJa API documentation](https://devlabsja.com/docs)
