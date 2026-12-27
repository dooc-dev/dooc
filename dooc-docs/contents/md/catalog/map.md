Select a point, line or area on this fictional harbor map to see its properties. Choose **Harbor shuttle** in the menu below the map. Clear the checkbox beside it to hide the route and see which stops lie inside the reserve. Check it again to bring the route back. Use **Fit map** to return to the full view.

![Shuttle route, reserve and three stops in GeoJSON](dooc-docs/contents/catalog/map/harbor.geojson)

## Elevation

This sample GPX track climbs from 128 to 456 metres. The profile follows the route from left to right, with distance along the horizontal axis. Select **Summit** to inspect the waypoint, then choose **Ridge loop** to bring back the profile.

![Sample ridge walk and elevation profile](dooc-docs/contents/catalog/map/ridge.gpx)

## KML folders

Drag the map to pan. Use the scroll wheel or the zoom buttons to change scale. With the map focused, use the arrow keys, **+**, **−** and **Home**.

Under **KML contents**, expand **Island cities › East Asia › Taiwan**. The file starts with **Taipei** hidden. Check its box to add the marker, then select its name to center the map. Click **Fit map** and toggle **East Asia** to hide or restore the whole folder while keeping the individual settings.

![Three island cities in KML](dooc-docs/contents/catalog/map/islands.kml)

Selecting a marker or using the feature menu reveals its path through the document. You can also inspect a hidden placemark without turning it on. Changes to visibility and expansion stay in this preview. KMZ files use the same controls.

The viewer draws GeoJSON, GPX, KML and KMZ offline. It uses bundled Natural Earth coastlines at regional scales and a coordinate grid at close range. It never downloads map tiles or follows links to other servers. For KMZ archives it opens the root `doc.kml` or the first KML document.

Files are limited to 16 MiB, 20,000 features and 300,000 positions. The KML documents inside a KMZ must also fit within 16 MiB. KML supports up to 20,000 containers and 300,000 XML elements with a maximum nesting depth of 64.
