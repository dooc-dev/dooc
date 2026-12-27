Open **List notes** to see how the `state` filter and pagination work. Compare **Create a note** with **Read a note**. The response adds an ID and review state to the fields supplied by the author.

```json
{
  "openapi": "3.1.0",
  "info": {
    "title": "Notes API",
    "version": "1.0.0",
    "description": "Collect and review field notes from a waterfront walk."
  },
  "paths": {
    "/notes": {
      "get": {
        "summary": "List notes",
        "operationId": "listNotes",
        "parameters": [
          {
            "name": "state",
            "in": "query",
            "description": "Filter notes by review state.",
            "schema": {
              "$ref": "#/components/schemas/State"
            }
          },
          {
            "name": "limit",
            "in": "query",
            "schema": {
              "type": "integer",
              "minimum": 1,
              "maximum": 100,
              "default": 20
            }
          },
          {
            "name": "cursor",
            "in": "query",
            "description": "Continue from the previous page.",
            "schema": {
              "type": "string"
            }
          }
        ],
        "responses": {
          "200": {
            "description": "A list of notes",
            "content": {
              "application/json": {
                "schema": {
                  "type": "object",
                  "required": [
                    "items"
                  ],
                  "properties": {
                    "items": {
                      "type": "array",
                      "items": {
                        "$ref": "#/components/schemas/Note"
                      }
                    },
                    "nextCursor": {
                      "type": "string",
                      "description": "Omitted on the last page."
                    }
                  }
                },
                "example": {
                  "items": [
                    {
                      "id": "n-107",
                      "title": "Pier lookout",
                      "state": "reviewed",
                      "tags": [
                        "walk",
                        "birds"
                      ],
                      "location": {
                        "longitude": -122.4076,
                        "latitude": 37.8078
                      }
                    }
                  ],
                  "nextCursor": "n-106"
                }
              }
            }
          }
        }
      },
      "post": {
        "summary": "Create a note",
        "operationId": "createNote",
        "requestBody": {
          "required": true,
          "content": {
            "application/json": {
              "schema": {
                "$ref": "#/components/schemas/NewNote"
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "The saved note",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Note"
                }
              }
            }
          },
          "400": {
            "description": "Invalid note",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Error"
                }
              }
            }
          }
        }
      }
    },
    "/notes/{noteId}": {
      "get": {
        "summary": "Read a note",
        "operationId": "getNote",
        "parameters": [
          {
            "name": "noteId",
            "in": "path",
            "required": true,
            "schema": {
              "type": "string"
            },
            "example": "n-107"
          }
        ],
        "responses": {
          "200": {
            "description": "One field note",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Note"
                }
              }
            }
          },
          "404": {
            "description": "Note not found",
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/Error"
                }
              }
            }
          }
        }
      }
    }
  },
  "components": {
    "schemas": {
      "State": {
        "type": "string",
        "enum": [
          "draft",
          "reviewed",
          "archived"
        ]
      },
      "NewNote": {
        "type": "object",
        "required": [
          "title"
        ],
        "properties": {
          "title": {
            "type": "string",
            "minLength": 1,
            "example": "Pier lookout"
          },
          "tags": {
            "type": "array",
            "uniqueItems": true,
            "items": {
              "type": "string"
            }
          },
          "location": {
            "type": "object",
            "required": [
              "longitude",
              "latitude"
            ],
            "properties": {
              "longitude": {
                "type": "number",
                "minimum": -180,
                "maximum": 180
              },
              "latitude": {
                "type": "number",
                "minimum": -90,
                "maximum": 90
              }
            }
          }
        }
      },
      "Note": {
        "allOf": [
          {
            "$ref": "#/components/schemas/NewNote"
          },
          {
            "type": "object",
            "required": [
              "id",
              "state"
            ],
            "properties": {
              "id": {
                "type": "string"
              },
              "state": {
                "$ref": "#/components/schemas/State"
              }
            }
          }
        ]
      },
      "Error": {
        "type": "object",
        "required": [
          "message"
        ],
        "properties": {
          "message": {
            "type": "string"
          }
        }
      }
    }
  }
}
```

Choose **JSON** to find the shared `Note` schema in the source. Compare the [same API in YAML](dooc-docs/contents/md/catalog/openapi-yaml.md).
