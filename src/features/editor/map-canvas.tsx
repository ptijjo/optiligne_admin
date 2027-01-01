'use client';

import type { EditorStop, LineString, Waypoint } from '@/features/editor/schemas';
import { bindShapePointerDrawing, getInitialMapCoordinates, observeMapSize } from '@/features/editor/map-interactions';
import L from 'leaflet';
import type { LatLngTuple } from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { Marker, MapContainer, Polyline, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

const stopIcon = L.divIcon({
  className: 'ol-stop-icon',
  html: '<span></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const stopSelectedIcon = L.divIcon({
  className: 'ol-stop-icon ol-stop-selected',
  html: '<span></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const waypointIcon = L.divIcon({
  className: 'ol-waypoint-icon',
  html: '<span></span>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
});

const vertexIcon = L.divIcon({
  className: 'ol-vertex-icon',
  html: '<span></span>',
  iconSize: [12, 12],
  iconAnchor: [6, 6],
});

type Props = {
  shape: LineString;
  stops: EditorStop[];
  waypoints: Waypoint[];
  addWaypointMode: boolean;
  addStopMode: boolean;
  editShapeMode: boolean;
  pickStopsMode: boolean;
  selectedStopIds: string[];
  pinnedVertexIndices: number[];
  stopDragEnabled?: boolean;
  lockedStopIds?: string[];
  onStopMove: (stopId: string, lat: number, lng: number) => void;
  onStopPick: (stopId: string) => void;
  onWaypointAdd: (lat: number, lng: number) => void;
  onMapAddStop: (lat: number, lng: number) => void;
  onWaypointMove: (index: number, lat: number, lng: number) => void;
  onShapePin: (lat: number, lng: number) => void;
  onVertexMove: (index: number, lat: number, lng: number) => void;
  onShapeRedraw: (strokeLngLat: number[][]) => void;
};

function ClickCapture({
  waypointMode,
  addStopMode,
  onWaypoint,
  onAddStop,
}: {
  waypointMode: boolean;
  addStopMode: boolean;
  onWaypoint: (lat: number, lng: number) => void;
  onAddStop: (lat: number, lng: number) => void;
}) {
  useMapEvents({
    click(e) {
      if (addStopMode) {
        onAddStop(e.latlng.lat, e.latlng.lng);
        return;
      }
      if (waypointMode) {
        onWaypoint(e.latlng.lat, e.latlng.lng);
      }
    },
  });
  return null;
}

function ShapeStroke({
  enabled,
  shape,
  onRedraw,
  onPin,
}: {
  enabled: boolean;
  shape: LineString;
  onRedraw: (strokeLngLat: number[][]) => void;
  onPin: (lat: number, lng: number) => void;
}) {
  const map = useMap();
  const [preview, setPreview] = useState<[number, number][]>([]);

  useEffect(() => {
    const el = map.getContainer();
    el.style.cursor = enabled ? 'crosshair' : '';
    const unbind = bindShapePointerDrawing(
      map,
      shape,
      enabled,
      onRedraw,
      onPin,
      setPreview,
    );
    return () => {
      el.style.cursor = '';
      unbind();
    };
  }, [enabled, map, onPin, onRedraw, shape]);

  if (preview.length < 2) {
    return null;
  }
  return (
    <Polyline
      positions={preview}
      pathOptions={{ color: '#c45c26', weight: 6, opacity: 0.95, dashArray: '8 6' }}
    />
  );
}

function FitMap({ coordinates, fallbackCenter }: { coordinates: LatLngTuple[]; fallbackCenter: LatLngTuple }) {
  const map = useMap();
  const initialView = useRef({ coordinates, fallbackCenter });
  useEffect(() => {
    return observeMapSize(map, initialView.current.coordinates, initialView.current.fallbackCenter);
  }, [map]);
  return null;
}

function MapBusyCursor({ busy }: { busy: boolean }) {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    el.classList.toggle('ol-map-busy', busy);
    return () => {
      el.classList.remove('ol-map-busy');
    };
  }, [busy, map]);
  return null;
}

export function MapCanvas({
  shape,
  stops,
  waypoints,
  addWaypointMode,
  addStopMode,
  editShapeMode,
  pickStopsMode,
  selectedStopIds,
  pinnedVertexIndices,
  stopDragEnabled = true,
lockedStopIds = [],
  onStopMove,
  onStopPick,
  onWaypointAdd,
  onMapAddStop,
  onWaypointMove,
  onShapePin,
  onVertexMove,
  onShapeRedraw,
}: Props) {
  const positions = shape.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]);
  const initialCoordinates = getInitialMapCoordinates(shape, stops);
  const center = stops[0]
    ? ([stops[0].lat, stops[0].lng] as [number, number])
    : ([49.12, 6.18] as [number, number]);
  const mapBusy = pickStopsMode || addWaypointMode || addStopMode;

  return (
    <MapContainer
      center={center}
      zoom={13}
      className="h-full w-full rounded-xl"
      scrollWheelZoom
    >
      <FitMap coordinates={initialCoordinates} fallbackCenter={center} />
      <MapBusyCursor busy={mapBusy || editShapeMode} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        subdomains="abc"
      />
      {positions.length >= 2 ? (
        <>
          <Polyline
            positions={positions}
            pathOptions={{
              color: '#122033',
              weight: editShapeMode ? 12 : 8,
              opacity: 0.18,
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
          <Polyline
            positions={positions}
            pathOptions={{
              color: 'var(--brand, #1a6b5a)',
              weight: editShapeMode ? 8 : 5,
              opacity: 0.95,
              lineCap: 'round',
              lineJoin: 'round',
            }}
          />
        </>
      ) : null}
      <ShapeStroke
        enabled={editShapeMode && !addStopMode}
        shape={shape}
        onRedraw={onShapeRedraw}
        onPin={onShapePin}
      />
      {stops.map((stop) => {
        const selected = selectedStopIds.includes(stop.stopId);
        return (
          <Marker
            key={`${stop.stopId}:${stop.sequence}`}
            position={[stop.lat, stop.lng]}
            draggable={
              !mapBusy &&
              stopDragEnabled &&
              !lockedStopIds.includes(stop.stopId)
            }
            icon={selected ? stopSelectedIcon : stopIcon}
            eventHandlers={{
              click: () => {
                if (pickStopsMode) {
                  onStopPick(stop.stopId);
                }
              },
              dragend: (event) => {
                const ll = event.target.getLatLng();
                onStopMove(stop.stopId, ll.lat, ll.lng);
              },
            }}
          >
            <Tooltip direction="top" offset={[0, -8]} opacity={0.95} className="ol-map-tooltip">
              {stop.name}
            </Tooltip>
          </Marker>
        );
      })}
      {waypoints.map((wp, i) => (
        <Marker
          key={`wp-${i}`}
          position={[wp.lat, wp.lng]}
          draggable
          icon={waypointIcon}
          eventHandlers={{
            dragend: (event) => {
              const ll = event.target.getLatLng();
              onWaypointMove(i, ll.lat, ll.lng);
            },
          }}
        >
          <Tooltip className="ol-map-tooltip">Point de passage {i + 1} — glissez pour déplacer</Tooltip>
        </Marker>
      ))}
      {pinnedVertexIndices.map((index) => {
        const pt = shape.coordinates[index];
        if (!pt) {
          return null;
        }
        const [lng, lat] = pt;
        return (
          <Marker
            key={`vx-${index}`}
            position={[lat, lng]}
            draggable
            icon={vertexIcon}
            eventHandlers={{
              dragend: (event) => {
                const ll = event.target.getLatLng();
                onVertexMove(index, ll.lat, ll.lng);
              },
            }}
          >
            <Tooltip className="ol-map-tooltip">Sommet du tracé — glissez pour corriger</Tooltip>
          </Marker>
        );
      })}
      <ClickCapture
        waypointMode={addWaypointMode && !pickStopsMode && !addStopMode}
        addStopMode={addStopMode}
        onWaypoint={onWaypointAdd}
        onAddStop={onMapAddStop}
      />
    </MapContainer>
  );
}
