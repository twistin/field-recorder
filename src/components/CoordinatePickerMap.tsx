import { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface CoordinatePickerMapProps {
  lat: number | null;
  lon: number | null;
  onPick: (coords: { lat: number; lon: number }) => void;
}

const DEFAULT_CENTER: [number, number] = [42.2406, -8.7207];

export function CoordinatePickerMap({ lat, lon, onPick }: CoordinatePickerMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const initialCenter: [number, number] =
      lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon)
        ? [lat, lon]
        : DEFAULT_CENTER;

    const map = L.map(element, {
      center: initialCenter,
      zoom: lat !== null && lon !== null ? 14 : 11,
      zoomControl: true,
      attributionControl: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    if (lat !== null && lon !== null && Number.isFinite(lat) && Number.isFinite(lon)) {
      markerRef.current = L.circleMarker([lat, lon], {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: '#ff7a2f',
        fillOpacity: 0.95,
      }).addTo(map);
    }

    map.on('click', (event: L.LeafletMouseEvent) => {
      const picked = {
        lat: Number(event.latlng.lat.toFixed(6)),
        lon: Number(event.latlng.lng.toFixed(6)),
      };
      if (markerRef.current) {
        markerRef.current.setLatLng([picked.lat, picked.lon]);
      } else {
        markerRef.current = L.circleMarker([picked.lat, picked.lon], {
          radius: 8,
          color: '#ffffff',
          weight: 2,
          fillColor: '#ff7a2f',
          fillOpacity: 0.95,
        }).addTo(map);
      }
      onPickRef.current(picked);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || lat === null || lon === null || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      return;
    }

    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lon]);
    } else {
      markerRef.current = L.circleMarker([lat, lon], {
        radius: 8,
        color: '#ffffff',
        weight: 2,
        fillColor: '#ff7a2f',
        fillOpacity: 0.95,
      }).addTo(map);
    }
    map.panTo([lat, lon], { animate: true });
  }, [lat, lon]);

  return (
    <div className="coordinate-picker-map">
      <div
        ref={containerRef}
        className="field-map coordinate-picker-map__canvas"
        role="application"
        aria-label="Mapa para seleccionar coordenadas de la toma"
      />
      <p className="module-copy text-xs coordinate-picker-map__hint">
        Haz clic en el mapa para fijar la ubicación de la toma.
      </p>
    </div>
  );
}
