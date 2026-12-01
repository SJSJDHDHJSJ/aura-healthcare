export function parseTreadmillData(characteristicValue) {
  const view = characteristicValue instanceof DataView
    ? characteristicValue
    : new DataView(
        characteristicValue.buffer,
        characteristicValue.byteOffset,
        characteristicValue.byteLength
      );
  let offset = 0;

  const ensureAvailable = (byteCount) => {
    if (offset + byteCount > view.byteLength) {
      throw new RangeError('The treadmill sent an incomplete FTMS data packet.');
    }
  };
  const readUint8 = () => {
    ensureAvailable(1);
    return view.getUint8(offset++);
  };
  const readUint16 = () => {
    ensureAvailable(2);
    const value = view.getUint16(offset, true);
    offset += 2;
    return value;
  };
  const readInt16 = () => {
    ensureAvailable(2);
    const value = view.getInt16(offset, true);
    offset += 2;
    return value;
  };
  const readUint24 = () => {
    ensureAvailable(3);
    const value = view.getUint8(offset) |
      (view.getUint8(offset + 1) << 8) |
      (view.getUint8(offset + 2) << 16);
    offset += 3;
    return value;
  };

  ensureAvailable(2);
  const flags = readUint16();
  let speedKmh = null;
  let distanceMeters = null;
  let calories = null;
  let heartRate = null;
  let elapsedTimeSeconds = null;

  if ((flags & 0x0001) === 0) speedKmh = readUint16() / 100;
  if (flags & 0x0002) {
    const averageSpeedKmh = readUint16() / 100;
    if (speedKmh === null) speedKmh = averageSpeedKmh;
  }
  if (flags & 0x0004) distanceMeters = readUint24();
  if (flags & 0x0008) {
    readInt16();
    readInt16();
  }
  if (flags & 0x0010) {
    readUint16();
    readUint16();
  }
  if (flags & 0x0020) readUint8();
  if (flags & 0x0040) readUint8();
  if (flags & 0x0080) {
    const rawCalories = readUint16();
    calories = rawCalories === 0xffff ? null : rawCalories;
    readUint16();
    readUint8();
  }
  if (flags & 0x0100) {
    const rawHeartRate = readUint8();
    heartRate = rawHeartRate === 0xff ? null : rawHeartRate;
  }
  if (flags & 0x0200) readUint8();
  if (flags & 0x0400) elapsedTimeSeconds = readUint16();
  if (flags & 0x0800) readUint16();
  if (flags & 0x1000) {
    readInt16();
    readInt16();
  }

  return {
    speedKmh,
    distanceMeters,
    calories,
    heartRate,
    elapsedTimeSeconds,
  };
}

export function formatDistanceKm(distanceMeters) {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) return null;
  return `${(distanceMeters / 1000).toFixed(3)} km`;
}
