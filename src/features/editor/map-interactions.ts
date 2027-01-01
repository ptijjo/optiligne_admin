import type { LatLngTuple, Map as LeafletMap } from 'leaflet';
import { isNearShape } from '@/features/editor/shape-edit';
import type { EditorStop, LineString } from '@/features/editor/schemas';

type MapViewport = Pick<LeafletMap, 'getContainer' | 'invalidateSize' | 'fitBounds' | 'setView'>;
type ShapeMap = Pick<LeafletMap, 'getContainer' | 'dragging' | 'touchZoom' | 'mouseEventToLatLng'>;

function validLatLng(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function getInitialMapCoordinates(
  shape: LineString | null | undefined,
  stops: EditorStop[],
): LatLngTuple[] {
  const shapeCoordinates = shape?.coordinates ?? [];
  if (
    shapeCoordinates.length >= 2 &&
    shapeCoordinates.every(([lng, lat]) => validLatLng(lat, lng))
  ) {
    return shapeCoordinates.map(([lng, lat]) => [lat, lng]);
  }

  const stopCoordinates = stops
    .filter((stop) => validLatLng(stop.lat, stop.lng))
    .map((stop) => [stop.lat, stop.lng] as LatLngTuple);
  if (stopCoordinates.length > 0) {
    return stopCoordinates;
  }

  return shapeCoordinates
    .filter(([lng, lat]) => validLatLng(lat, lng))
    .map(([lng, lat]) => [lat, lng]);
}

export function observeMapSize(
  map: MapViewport,
  coordinates: LatLngTuple[],
  fallbackCenter: LatLngTuple,
): () => void {
  const container = map.getContainer();
  let initialViewApplied = false;
  let frame = 0;

  const update = () => {
    if (container.clientWidth === 0 || container.clientHeight === 0) {
      return;
    }
    map.invalidateSize({ pan: false });
    if (initialViewApplied) {
      return;
    }
    initialViewApplied = true;
    if (coordinates.length >= 2) {
      map.fitBounds(coordinates, { padding: [32, 32], maxZoom: 16 });
    } else {
      map.setView(coordinates[0] ?? fallbackCenter, 13);
    }
  };

  const observer =
    typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => update());
  observer?.observe(container);
  window.addEventListener('resize', update);
  frame = window.requestAnimationFrame(update);

  return () => {
    observer?.disconnect();
    window.removeEventListener('resize', update);
    if (frame) {
      window.cancelAnimationFrame(frame);
    }
  };
}

export function bindShapePointerDrawing(
  map: ShapeMap,
  shape: LineString,
  enabled: boolean,
  onRedraw: (strokeLngLat: number[][]) => void,
  onPin: (lat: number, lng: number) => void,
  onPreview: (positions: [number, number][]) => void,
): () => void {
  if (!enabled) {
    return () => {};
  }

  const container = map.getContainer();
  let pointerId: number | null = null;
  let samples: number[][] = [];

  const pointFor = (event: PointerEvent) => {
    const point = map.mouseEventToLatLng(event);
    return [point.lng, point.lat];
  };

  const finish = (event: PointerEvent, cancelled: boolean) => {
    if (event.pointerId !== pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const stroke = samples;
    samples = [];
    pointerId = null;
    map.dragging.enable();
    map.touchZoom.enable();
    onPreview([]);
    if (container.hasPointerCapture?.(event.pointerId)) {
      container.releasePointerCapture(event.pointerId);
    }
    if (cancelled || stroke.length < 2) {
      return;
    }
    const first = stroke[0];
    const last = stroke[stroke.length - 1];
    const dx = last[0] - first[0];
    const dy = last[1] - first[1];
    if (stroke.length >= 4 || dx * dx + dy * dy > 1e-8) {
      onRedraw(stroke);
    } else {
      onPin(first[1], first[0]);
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    if (event.target instanceof Element && event.target.closest('.leaflet-marker-icon, .leaflet-control')) {
      return;
    }
    const point = pointFor(event);
    if (!isNearShape(shape, point[1], point[0])) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    pointerId = event.pointerId;
    samples = [point];
    onPreview([[point[1], point[0]]]);
    map.dragging.disable();
    map.touchZoom.disable();
    try {
      container.setPointerCapture?.(event.pointerId);
    } catch {
      // Some browsers do not support pointer capture for this Leaflet surface.
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const point = pointFor(event);
    const last = samples[samples.length - 1];
    const dx = point[0] - last[0];
    const dy = point[1] - last[1];
    if (dx * dx + dy * dy < 1.6e-9) {
      return;
    }
    samples.push(point);
    onPreview(samples.map(([lng, lat]) => [lat, lng]));
  };

  const onPointerUp = (event: PointerEvent) => finish(event, false);
  const onPointerCancel = (event: PointerEvent) => finish(event, true);

  container.addEventListener('pointerdown', onPointerDown, { passive: false });
  container.addEventListener('pointermove', onPointerMove, { passive: false });
  container.addEventListener('pointerup', onPointerUp);
  container.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);

  return () => {
    container.removeEventListener('pointerdown', onPointerDown);
    container.removeEventListener('pointermove', onPointerMove);
    container.removeEventListener('pointerup', onPointerUp);
    container.removeEventListener('pointercancel', onPointerCancel);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    if (pointerId !== null) {
      map.dragging.enable();
      map.touchZoom.enable();
      pointerId = null;
      samples = [];
    }
  };
}
