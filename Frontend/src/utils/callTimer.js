export function getElapsedSeconds(startedAt, currentTime) {
  if (!Number.isFinite(startedAt) || !Number.isFinite(currentTime)) return 0;
  return Math.max(0, Math.floor((currentTime - startedAt) / 1000));
}

export function formatElapsedTime(seconds) {
  const totalSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const remainingSeconds = totalSeconds % 60;
  const formattedMinutes = minutes.toString().padStart(2, '0');
  const formattedSeconds = remainingSeconds.toString().padStart(2, '0');
  return hours > 0
    ? `${hours.toString().padStart(2, '0')}:${formattedMinutes}:${formattedSeconds}`
    : `${formattedMinutes}:${formattedSeconds}`;
}
