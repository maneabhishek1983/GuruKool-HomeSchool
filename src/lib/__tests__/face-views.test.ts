/**
 * @jest-environment node
 */
import {
  decryptFaceDescriptor,
  decryptFaceDescriptorSet,
  encryptFaceDescriptor,
  encryptFaceDescriptorSet,
} from '@/lib/face-encryption';
import {
  compareWithDescriptorSet,
  enrolmentViewsAgree,
} from '@/lib/face-matching';
import { estimateYaw, type Point2D } from '@/lib/face-liveness';

const face = (seed: number) =>
  Array.from({ length: 128 }, (_, i) => Math.sin(seed * 31 + i) * 0.1);
const nudge = (d: number[], by: number) =>
  d.map((v, i) => v + (i % 2 ? by : -by) / Math.sqrt(128));

beforeAll(() => {
  process.env.FACE_ENCRYPTION_KEY = 'a'.repeat(64);
});

describe('face descriptor sets', () => {
  it('round-trips a front view and two turned views', async () => {
    const views = [face(1), nudge(face(1), 0.3), nudge(face(1), -0.3)];
    const back = await decryptFaceDescriptorSet(
      await encryptFaceDescriptorSet(views)
    );
    expect(back).toHaveLength(3);
    back.forEach((view, n) =>
      view.forEach((v, i) => expect(v).toBeCloseTo(views[n]?.[i] ?? 0, 5))
    );
  });

  it('still reads an older single-descriptor enrolment', async () => {
    const one = face(2);
    const back = await decryptFaceDescriptorSet(
      await encryptFaceDescriptor(one)
    );
    expect(back).toHaveLength(1);
    expect(
      await decryptFaceDescriptor(await encryptFaceDescriptor(one))
    ).toHaveLength(128);
  });

  it('refuses an empty or oversized set', async () => {
    await expect(encryptFaceDescriptorSet([])).rejects.toThrow();
    await expect(
      encryptFaceDescriptorSet(Array.from({ length: 6 }, (_, n) => face(n)))
    ).rejects.toThrow();
  });
});

describe('enrolment views', () => {
  it('accepts turned views of the same face and rejects another face', () => {
    const front = face(1);
    expect(
      enrolmentViewsAgree(front, [nudge(front, 0.4), nudge(front, -0.4)])
    ).toBe(true);
    expect(enrolmentViewsAgree(front, [nudge(front, 0.4), face(9)])).toBe(
      false
    );
  });

  it('matches against the closest stored view', () => {
    const front = face(1);
    const side = nudge(front, 0.5);
    const captured = nudge(side, 0.05);
    const result = compareWithDescriptorSet([front, side], captured);
    expect(result.distance).toBeLessThan(0.1);
    expect(result.matched).toBe(true);
  });
});

describe('estimateYaw', () => {
  const landmarks = (noseX: number): Point2D[] =>
    Array.from({ length: 68 }, (_, i) =>
      i === 0
        ? { x: 100, y: 100 }
        : i === 16
          ? { x: 300, y: 100 }
          : i === 30
            ? { x: noseX, y: 150 }
            : { x: 200, y: 120 }
    );

  it('is about zero facing the camera and clearly signed when turned', () => {
    expect(Math.abs(estimateYaw(landmarks(200)) ?? 1)).toBeLessThan(0.01);
    expect(estimateYaw(landmarks(250))).toBeCloseTo(0.25);
    expect(estimateYaw(landmarks(150))).toBeCloseTo(-0.25);
  });

  it('returns null without the needed points', () => {
    expect(estimateYaw([])).toBeNull();
  });
});
