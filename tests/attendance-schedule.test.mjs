import assert from "node:assert/strict";
import test from "node:test";
import { coverageGaps, coverageMessage, minutesLabel } from "../src/features/asistencia/domain/schedule-time.ts";

const cases = [
  [
    [
      {
        "start": "09:00",
        "end": "14:00",
        "kind": "P"
      },
      {
        "start": "15:00",
        "end": "22:00",
        "kind": "P"
      }
    ],
    [
      {
        "start": 840,
        "end": 900
      }
    ]
  ],
  [
    [
      {
        "start": "09:00",
        "end": "15:00",
        "kind": "P"
      },
      {
        "start": "15:00",
        "end": "22:00",
        "kind": "P"
      }
    ],
    []
  ],
  [
    [
      {
        "start": "09:00",
        "end": "17:00",
        "kind": "P"
      },
      {
        "start": "15:00",
        "end": "22:00",
        "kind": "P"
      }
    ],
    []
  ],
  [
    [
      {
        "start": "15:00",
        "end": "22:00",
        "kind": "P"
      }
    ],
    [
      {
        "start": 540,
        "end": 900
      }
    ]
  ],
  [
    [
      {
        "start": "09:00",
        "end": "17:00",
        "kind": "P"
      }
    ],
    [
      {
        "start": 1020,
        "end": 1320
      }
    ]
  ],
  [
    [
      {
        "start": "09:00",
        "end": "22:00",
        "kind": "AC"
      }
    ],
    []
  ],
  [
    [
      {
        "start": "09:00",
        "end": "22:00",
        "kind": "D"
      }
    ],
    [
      {
        "start": 540,
        "end": 1320
      }
    ]
  ],
  [
    [
      {
        "start": "08:00",
        "end": "12:00",
        "kind": "P"
      },
      {
        "start": "10:00",
        "end": "11:00",
        "kind": "P"
      },
      {
        "start": "12:00",
        "end": "23:00",
        "kind": "P"
      }
    ],
    []
  ],
  [
    [
      {
        "start": "09:00",
        "end": "12:00",
        "kind": "P"
      },
      {
        "start": "13:00",
        "end": "14:00",
        "kind": "P"
      },
      {
        "start": "16:00",
        "end": "22:00",
        "kind": "P"
      }
    ],
    [
      {
        "start": 720,
        "end": 780
      },
      {
        "start": 840,
        "end": 960
      }
    ]
  ],
  [
    [],
    [
      {
        "start": 540,
        "end": 1320
      }
    ]
  ]
];
cases.forEach(([entries, expected], index) => {
  test(`Cobertura diaria: caso ${index+1}`, () => assert.deepEqual(coverageGaps(entries), expected));
});
test("Detalle de huecos y exceso en horas y minutos", () => {
  assert.equal(coverageMessage({start:840,end:900}), "Sin cobertura: 14:00–15:00 (1 h)");
  assert.equal(minutesLabel(150), "2 h 30 min");
});
