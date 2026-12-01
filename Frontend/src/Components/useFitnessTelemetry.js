import { useContext } from 'react';
import { FitnessTelemetryContext } from './FitnessTelemetryContext.js';

export function useFitnessTelemetry() {
  const context = useContext(FitnessTelemetryContext);
  if (!context) {
    throw new Error('useFitnessTelemetry must be used within FitnessTelemetryProvider.');
  }
  return context;
}
