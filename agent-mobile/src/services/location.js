import * as Location from 'expo-location';
import * as Battery from 'expo-battery';
import { apiFetch } from './api';

export async function getCurrentGpsPosition() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    throw new Error('Location permission is required to track field visits and duty status.');
  }

  try {
    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: pos.coords.accuracy,
    };
  } catch (err) {
    // Fallback to last known location when indoors or GPS signal is weak
    const last = await Location.getLastKnownPositionAsync({ maxAge: 300000 });
    if (last?.coords) {
      return {
        latitude: last.coords.latitude,
        longitude: last.coords.longitude,
        accuracy: last.coords.accuracy,
      };
    }
    throw err;
  }
}

export async function sendLiveLocationPing(isOnDuty = true) {
  const coords = await getCurrentGpsPosition();
  let batteryLevel = null;
  try {
    const level = await Battery.getBatteryLevelAsync();
    if (level >= 0) batteryLevel = Math.round(level * 100);
  } catch {
    batteryLevel = null;
  }

  await apiFetch('/api/locations/ping', {
    method: 'POST',
    body: {
      ...coords,
      battery_level: batteryLevel,
      is_on_duty: isOnDuty,
    },
  });

  return { ...coords, battery_level: batteryLevel };
}
