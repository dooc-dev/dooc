This fictional walk along the San Francisco waterfront opens as a map. Use the feature menu to switch between the route, three stops and a picnic area. Use the checkbox next to the menu to hide the selected feature. Each feature keeps its own visibility setting while you explore the map. Select **Fit map** to see the whole walk again.

```json
{
  "type": "FeatureCollection",
  "features": [
    {
      "type": "Feature",
      "properties": {
        "name": "Waterfront walk",
        "durationMinutes": 55,
        "stops": ["Cove", "Pier lookout", "Ferry plaza"]
      },
      "geometry": {
        "type": "LineString",
        "coordinates": [
          [-122.4202, 37.8082], [-122.4164, 37.8080], [-122.4138, 37.8079],
          [-122.4101, 37.8083], [-122.4076, 37.8078], [-122.4050, 37.8067],
          [-122.4015, 37.8054], [-122.4001, 37.8035], [-122.3974, 37.8008],
          [-122.3958, 37.7984], [-122.3933, 37.7955]
        ]
      }
    },
    {
      "type": "Feature",
      "properties": { "name": "Cove", "time": "09:00", "facilities": ["Water", "Bike rack"] },
      "geometry": { "type": "Point", "coordinates": [-122.4202, 37.8082] }
    },
    {
      "type": "Feature",
      "properties": { "name": "Pier lookout", "time": "09:20", "pauseMinutes": 10 },
      "geometry": { "type": "Point", "coordinates": [-122.4076, 37.8078] }
    },
    {
      "type": "Feature",
      "properties": { "name": "Ferry plaza", "time": "09:55", "connections": ["Ferry", "Tram"] },
      "geometry": { "type": "Point", "coordinates": [-122.3933, 37.7955] }
    },
    {
      "type": "Feature",
      "properties": { "name": "Picnic area", "tables": 8, "hours": { "open": "08:00", "close": "18:00" } },
      "geometry": {
        "type": "Polygon",
        "coordinates": [[
          [-122.4056, 37.8036], [-122.4026, 37.8032], [-122.4020, 37.8045],
          [-122.4044, 37.8053], [-122.4056, 37.8036]
        ]]
      }
    }
  ]
}
```

Choose **JSON** above the map to inspect the coordinates. Each pair gives longitude first and latitude second. The picnic area closes its boundary by repeating its first point. Move one of its middle points in the editor, then check the new shape.

Compare [files that open directly as maps](dooc-docs/contents/md/catalog/map.md).
