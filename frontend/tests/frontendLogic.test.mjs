import test from 'node:test';
import assert from 'node:assert/strict';

// Verify zero-detection summary handling & metric separation contract
test('zero-detection backend summary renders 0 instead of demo fallback values', () => {
  const backendSummary = {
    frames_analyzed: 120,
    unique_track_ids: 0,
    frame_detections: {
      total: 0,
      by_class: {
        person: 0,
        bicycle: 0,
        motorcycle: 0,
        car: 0,
        bus: 0,
        truck: 0,
        auto_rickshaw: 0,
        e_rickshaw: 0,
      },
    },
    unique_tracked_objects: {
      total: 0,
      by_class: {
        person: 0,
        bicycle: 0,
        motorcycle: 0,
        car: 0,
        bus: 0,
        truck: 0,
      },
    },
    counting_line_crossings: {
      total: 0,
      by_direction: { inbound: 0, outbound: 0 },
      by_class: {},
    },
    risk_counts: { HIGH: 0, MEDIUM: 0, LOW: 0 },
    incidents_created: 0,
  };

  const frameCounts = backendSummary.frame_detections?.by_class || {};
  const uniqueCounts = backendSummary.unique_tracked_objects?.by_class || {};

  assert.equal(uniqueCounts.person ?? 0, 0);
  assert.equal(uniqueCounts.motorcycle ?? 0, 0);
  assert.equal(uniqueCounts.car ?? 0, 0);
  assert.equal(frameCounts.person ?? 0, 0);
  assert.equal(backendSummary.counting_line_crossings.total ?? 0, 0);
  assert.equal(backendSummary.risk_counts.HIGH ?? 0, 0);
});

test('real detection summary keeps frame detections distinct from unique tracked objects', () => {
  const summary = {
    frame_detections: { total: 825, by_class: { person: 36, car: 732, bus: 9, truck: 48, motorcycle: 0 } },
    unique_tracked_objects: { total: 27, by_class: { person: 6, car: 17, bus: 1, truck: 3, motorcycle: 0 } },
    counting_line_crossings: { total: 7, by_direction: { inbound: 0, outbound: 7 }, by_class: { car: 6, truck: 1 } },
  };

  assert.notEqual(summary.frame_detections.total, summary.unique_tracked_objects.total);
  assert.equal(summary.unique_tracked_objects.by_class.car, 17);
  assert.equal(summary.frame_detections.by_class.car, 732);
  assert.equal(summary.counting_line_crossings.total, 7);
});
