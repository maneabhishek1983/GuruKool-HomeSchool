import { checkGeofence, distanceInMeters } from '@/lib/geofence';

// Reading town centre, and a point roughly 111 m further north
// (0.001° of latitude is about 111 m anywhere on Earth).
const home = { latitude: 51.4543, longitude: -0.9781 };
const north111m = { latitude: 51.4553, longitude: -0.9781 };

describe('distanceInMeters', () => {
  it('is zero for the same point', () => {
    expect(distanceInMeters(home, home)).toBe(0);
  });

  it('measures 0.001° of latitude as about 111 m', () => {
    const distance = distanceInMeters(home, north111m);
    expect(distance).toBeGreaterThan(110);
    expect(distance).toBeLessThan(112.5);
  });
});

describe('checkGeofence', () => {
  it('accepts a position inside the radius', () => {
    const result = checkGeofence({ ...north111m, accuracy: 5 }, home, 150);
    expect(result.withinGeofence).toBe(true);
    expect(result.radiusMeters).toBe(150);
  });

  it('refuses a position outside the radius', () => {
    const result = checkGeofence({ ...north111m, accuracy: 5 }, home, 100);
    expect(result.withinGeofence).toBe(false);
    expect(result.distanceMeters).toBe(111);
  });

  it('gives the benefit of reported GPS error', () => {
    // 111 m away, 100 m fence, but the phone says it may be 20 m out.
    const result = checkGeofence({ ...north111m, accuracy: 20 }, home, 100);
    expect(result.withinGeofence).toBe(true);
  });

  it('caps that benefit so a vague reading cannot stretch the fence', () => {
    // About 555 m away; claiming 1 km accuracy must not let it through.
    const far = { latitude: 51.4593, longitude: -0.9781 };
    const result = checkGeofence({ ...far, accuracy: 1000 }, home, 100);
    expect(result.withinGeofence).toBe(false);
  });

  it('falls back to 100 m when no radius is set', () => {
    expect(checkGeofence(home, home, null).radiusMeters).toBe(100);
    expect(checkGeofence(home, home, 0).radiusMeters).toBe(100);
  });
});
