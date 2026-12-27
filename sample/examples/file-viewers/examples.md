# Project viewers

Open **Plugins → File viewers** and review the two local requests. The same module draws a note and summarizes JSON objects that have a title.

![A note](meeting.note)

After approval, **Summary** opens first. It lists each session and its host. Select **Record** to check the room capacity and equipment, then select **JSON** to read the source.

```json
{
  "title": "Workshop",
  "summary": "Bring a file to the viewer lab. We will test it offline before lunch.",
  "date": "2027-03-13",
  "venue": { "room": "North", "capacity": 24, "equipment": ["Projector", "Wi-Fi"] },
  "sessions": [
    { "start": "09:00", "topic": "Introductions", "host": "Mina", "minutes": 15 },
    { "start": "09:15", "topic": "Map a route", "host": "Ren", "minutes": 45 },
    { "start": "10:15", "topic": "Design a viewer", "host": "Alex", "minutes": 60 },
    { "start": "11:15", "topic": "Offline review", "host": "Mina", "minutes": 30 }
  ]
}
```

The room booking has no title, so dooc skips **Summary** and shows **Record**.

```json
{
  "room": "North",
  "seats": 24,
  "reserved": { "participants": 18, "hosts": 3 },
  "layout": [
    { "tables": 4, "seatsPerTable": 5 },
    { "tables": 1, "seatsPerTable": 4 }
  ],
  "accessible": true
}
```

The table viewer shipped with dooc reads the schedule, including the breaks between sessions.

![Schedule](schedule.data)
