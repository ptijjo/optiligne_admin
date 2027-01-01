import { MapEditor } from '@/features/editor/map-editor';
import {
  bindShapePointerDrawing,
  getInitialMapCoordinates,
  observeMapSize,
} from '@/features/editor/map-interactions';
import { API, http, jsonOk } from '@/test/msw/http';
import { server } from '@/test/msw/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const toastSuccess = vi.fn();
vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: vi.fn(),
    warning: vi.fn(),
  },
}));

vi.mock('next/dynamic', () => ({
  default: () =>
    function MapCanvasStub({
      addWaypointMode,
      onWaypointAdd,
    }: {
      addWaypointMode?: boolean;
      onWaypointAdd?: (lat: number, lng: number) => void;
    }) {
      return (
        <div data-testid="map-canvas-stub">
          {addWaypointMode ? (
            <button type="button" onClick={() => onWaypointAdd?.(49.201, 6.927)}>
              Poser le point de passage
            </button>
          ) : null}
        </div>
      );
    },
}));

const draftR1 = {
  routeId: 'R1',
  shortName: '57S012',
  longName: 'Collège',
  routeType: 713,
  tripId: 'T1',
  shapeId: 'S1',
  feedVersion: 'v1',
  shape: { type: 'LineString' as const, coordinates: [[6.9, 49.1], [6.91, 49.12]] },
  stops: [{ stopId: 'ST1', name: 'Mairie', sequence: 1, lat: 49.201, lng: 6.928 }],
};

const draftPair = {
  ...draftR1,
  stops: [
    { stopId: 'ST1', name: 'Mairie', sequence: 1, lat: 49.201, lng: 6.928 },
    { stopId: 'ST2', name: 'École', sequence: 2, lat: 49.11, lng: 6.85 },
  ],
};

const draftR2 = {
  ...draftR1,
  routeId: 'R2',
  tripId: 'T2',
  stops: [{ stopId: 'ST2', name: 'École', sequence: 1, lat: 49.11, lng: 6.85 }],
};

function renderEditor(routeId: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MapEditor routeId={routeId} operatorCode="OP-A" depotCode="DEP-1" />
    </QueryClientProvider>,
  );
}

beforeAll(() => {
  server.listen();
});
afterEach(() => {
  server.resetHandlers();
  toastSuccess.mockClear();
});
afterAll(() => {
  server.close();
});

describe('MapEditor — brouillon local', () => {
  it('cadre le tracé complet et replie sur les coordonnées d’arrêts disponibles', () => {
    expect(getInitialMapCoordinates(draftR1.shape, draftR1.stops)).toEqual([
      [49.1, 6.9],
      [49.12, 6.91],
    ]);
    expect(getInitialMapCoordinates({ type: 'LineString', coordinates: [] }, draftPair.stops)).toEqual([
      [49.201, 6.928],
      [49.11, 6.85],
    ]);
    expect(getInitialMapCoordinates({ type: 'LineString', coordinates: [[6.9, 49.1]] }, draftPair.stops)).toEqual([
      [49.201, 6.928],
      [49.11, 6.85],
    ]);
  });

  it('attend une taille réelle avant le cadrage puis invalide la carte aux redimensionnements', () => {
    const container = document.createElement('div');
    Object.defineProperties(container, {
      clientWidth: { configurable: true, value: 0 },
      clientHeight: { configurable: true, value: 0 },
    });
    let resize: ResizeObserverCallback | undefined;
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { resize = callback; }
      observe = vi.fn();
      disconnect = disconnect;
      unobserve = vi.fn();
    });
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const map = {
      getContainer: () => container,
      invalidateSize: vi.fn(),
      fitBounds: vi.fn(),
      setView: vi.fn(),
    };
    const stop = observeMapSize(map as never, getInitialMapCoordinates(draftR1.shape, draftR1.stops), [49.12, 6.18]);

    Object.defineProperties(container, {
      clientWidth: { configurable: true, value: 640 },
      clientHeight: { configurable: true, value: 360 },
    });
    resize?.([], {} as ResizeObserver);
    expect(map.fitBounds).toHaveBeenCalledWith(
      [[49.1, 6.9], [49.12, 6.91]],
      { padding: [32, 32], maxZoom: 16 },
    );
    resize?.([], {} as ResizeObserver);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    expect(map.invalidateSize).toHaveBeenCalledTimes(2);

    stop();
    expect(disconnect).toHaveBeenCalledOnce();
    vi.unstubAllGlobals();
  });

  it('dessine au pointeur tactile uniquement au contact du tracé et libère Leaflet ailleurs', () => {
    const container = document.createElement('div');
    const map = {
      getContainer: () => container,
      dragging: { enable: vi.fn(), disable: vi.fn() },
      touchZoom: { enable: vi.fn(), disable: vi.fn() },
      mouseEventToLatLng: (event: MouseEvent) =>
        event.clientX > 50
          ? { lat: 50, lng: 8 }
          : { lat: 49.1 + event.clientY * 0.00001, lng: 6.9 + event.clientX * 0.00001 },
    };
    const onRedraw = vi.fn();
    const onPin = vi.fn();
    const unbind = bindShapePointerDrawing(map as never, draftR1.shape, true, onRedraw, onPin, vi.fn());
    const dispatchPointer = (type: string, clientX: number, clientY: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX, clientY });
      container.dispatchEvent(event);
      return event;
    };

    const outside = dispatchPointer('pointerdown', 80, 80);
    expect(outside.defaultPrevented).toBe(false);
    expect(map.dragging.disable).not.toHaveBeenCalled();

    const start = dispatchPointer('pointerdown', 0, 0);
    expect(start.defaultPrevented).toBe(true);
    expect(map.dragging.disable).toHaveBeenCalledOnce();
    expect(map.touchZoom.disable).toHaveBeenCalledOnce();
    dispatchPointer('pointermove', 100, 100);
    dispatchPointer('pointerup', 100, 100);

    expect(onRedraw).toHaveBeenCalledOnce();
    expect(onPin).not.toHaveBeenCalled();
    expect(map.dragging.enable).toHaveBeenCalledOnce();
    expect(map.touchZoom.enable).toHaveBeenCalledOnce();
    const wheel = new WheelEvent('wheel', { bubbles: true, cancelable: true });
    container.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(false);
    unbind();
  });

  it('adapte la carte du mobile à la tablette et garde le panneau compact', async () => {
    server.use(http.get(`${API}/admin/routes/R1`, () => jsonOk(draftR1)));
    renderEditor('R1');

    await screen.findByLabelText('Latitude');
    const panel = screen.getByRole('complementary', { name: 'Panneau d’édition' });
    const layout = panel.parentElement;
    const map = layout?.firstElementChild;

    expect(layout).toHaveClass('grid-cols-1');
    expect(layout).toHaveClass('lg:grid-cols-[minmax(0,1fr)_20rem]');
    expect(map).toHaveClass('h-[min(44dvh,22rem)]');
    expect(map).toHaveClass('md:h-[min(48dvh,25rem)]');
    expect(panel).toHaveClass('lg:overflow-y-auto');
    expect(panel).not.toHaveClass('overflow-y-auto');
  });

  it('affiche les arrêts du feed dès le chargement, sans copie via effet', async () => {
    server.use(http.get(`${API}/admin/routes/R1`, () => jsonOk(draftR1)));
    renderEditor('R1');

    expect(await screen.findByLabelText('Latitude')).toHaveValue(49.201);
    expect(screen.getByLabelText('Longitude')).toHaveValue(6.928);
    expect(screen.getByText('Version feed : v1')).toBeInTheDocument();
    expect(screen.getAllByText('Mairie').length).toBeGreaterThan(0);
  });

  it('distingue un parcours enregistré des modifications à enregistrer', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`${API}/admin/routes/R1`, () => jsonOk(draftR1)),
      http.post(`${API}/admin/routes/R1/save`, () => jsonOk({ feedVersion: 'v2', message: 'Parcours enregistré.' })),
    );
    renderEditor('R1');

    const status = await screen.findByRole('status', { name: 'État du parcours' });
    expect(status).toHaveTextContent('Parcours enregistré');
    const latitude = screen.getByLabelText('Latitude');
    await user.clear(latitude);
    await user.type(latitude, '49.5');
    expect(status).toHaveTextContent('Modifications à enregistrer');

    await user.click(screen.getByRole('button', { name: 'Enregistrer le parcours' }));
    await waitFor(() => expect(status).toHaveTextContent('Parcours enregistré'));
  });

  it('permet de changer le type de ligne', async () => {
    const user = userEvent.setup();
    let savedType = 0;
    server.use(
      http.get(`${API}/admin/routes/R1`, () => jsonOk(draftR1)),
      http.patch(`${API}/admin/routes/R1/type`, async ({ request }) => {
        const body = (await request.json()) as { routeType: number };
        savedType = body.routeType;
        return jsonOk({ ...draftR1, routeType: body.routeType });
      }),
    );
    renderEditor('R1');

    const select = await screen.findByLabelText('Type de ligne');
    expect(select).toHaveValue('associee');
    await user.selectOptions(select, 'scolaire');
    await waitFor(() => expect(savedType).toBe(712));
    expect(select).toHaveValue('scolaire');
  });

  it('affiche et enregistre les horaires de la course', async () => {
    const user = userEvent.setup();
    let posted: { stops?: { stopId: string; arrivalSec: number }[] } | undefined;
    server.use(
      http.get(`${API}/admin/routes/R1`, () =>
        jsonOk({
          ...draftPair,
          stops: [
            { ...draftPair.stops[0], arrivalSec: 26100, departureSec: 26100 },
            { ...draftPair.stops[1], arrivalSec: 27000, departureSec: 27000 },
          ],
        }),
      ),
      http.get(`${API}/catalog/trips/T1/stops`, () =>
        jsonOk([
          { stopId: 'ST1', name: 'Mairie', sequence: 1, arrivalSec: 26100, departureSec: 26100 },
          { stopId: 'ST2', name: 'École', sequence: 2, arrivalSec: 27000, departureSec: 27000 },
        ]),
      ),
      http.patch(`${API}/admin/routes/R1/trips/T1/stop-times`, async ({ request }) => {
        posted = (await request.json()) as { stops?: { stopId: string; arrivalSec: number }[] };
        return jsonOk({
          feedVersion: 'v1',
          message: 'Horaires enregistrés. Les téléphones du dépôt les utiliseront au prochain chargement du catalogue.',
        });
      }),
    );
    render(
      <QueryClientProvider
        client={new QueryClient({
          defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        })}
      >
        <MapEditor routeId="R1" operatorCode="OP-A" depotCode="DEP-1" tripId="T1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByLabelText('Horaire Mairie')).toHaveValue('07:15');
    const ecole = screen.getByLabelText('Horaire École');
    fireEvent.change(ecole, { target: { value: '07:40' } });
    expect(screen.getByRole('status', { name: 'État des horaires' })).toHaveTextContent('Horaires à enregistrer');
    await user.click(screen.getByRole('button', { name: 'Enregistrer les horaires' }));
    await waitFor(() => {
      expect(posted?.stops).toEqual([
        { stopId: 'ST1', sequence: 1, arrivalSec: 26100, departureSec: 26100 },
        { stopId: 'ST2', sequence: 2, arrivalSec: 27600, departureSec: 27600 },
      ]);
    });
    expect(toastSuccess).toHaveBeenCalledWith(
      'Horaires enregistrés. Les téléphones du dépôt les utiliseront au prochain chargement du catalogue.',
    );
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'État des horaires' })).toHaveTextContent('Horaires enregistrés');
    });
  });

  it('Annuler restaure les coordonnées du serveur après un déplacement local', async () => {
    const user = userEvent.setup();
    server.use(http.get(`${API}/admin/routes/R1`, () => jsonOk(draftR1)));
    renderEditor('R1');

    const lat = await screen.findByLabelText('Latitude');
    await user.clear(lat);
    await user.type(lat, '49.5');
    expect(lat).toHaveValue(49.5);

    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.getByLabelText('Latitude')).toHaveValue(49.201);
  });

  it('réinitialise le brouillon quand on change de ligne', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`${API}/admin/routes/R1`, () => jsonOk(draftR1)),
      http.get(`${API}/admin/routes/R2`, () => jsonOk(draftR2)),
    );

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    function Harness({ routeId }: { routeId: string }) {
      return (
        <QueryClientProvider client={client}>
          <MapEditor routeId={routeId} operatorCode="OP-A" depotCode="DEP-1" />
        </QueryClientProvider>
      );
    }

    const { rerender } = render(<Harness routeId="R1" />);
    const lat = await screen.findByLabelText('Latitude');
    await user.clear(lat);
    await user.type(lat, '49.5');

    rerender(<Harness routeId="R2" />);
    expect(await screen.findByLabelText('Latitude')).toHaveValue(49.11);
    expect(screen.getAllByText('École').length).toBeGreaterThan(0);
  });

  it('permet d’activer l’ajustement manuel du tracé', async () => {
    const user = userEvent.setup();
    server.use(http.get(`${API}/admin/routes/R1`, () => jsonOk(draftR1)));
    renderEditor('R1');
    const toggle = await screen.findByRole('button', { name: 'Tracer' });
    await user.click(toggle);
    expect(screen.getByText(/Glissez le tracé le long des rues/)).toBeInTheDocument();
  });

  it('colle le tracé actuel sur les rues (map matching), sans recalculer A→B', async () => {
    const user = userEvent.setup();
    const drawn = {
      ...draftR1,
      shape: {
        type: 'LineString' as const,
        coordinates: [
          [6.929, 49.2],
          [6.928, 49.201],
          [6.927, 49.2],
          [6.927, 49.196],
        ],
      },
    };
    let posted: { shape?: { coordinates: number[][] } } | undefined;
    server.use(
      http.get(`${API}/admin/routes/R1`, () => jsonOk(drawn)),
      http.post(`${API}/admin/routes/R1/match`, async ({ request }) => {
        posted = (await request.json()) as { shape?: { coordinates: number[][] } };
        return jsonOk({
          shape: {
            type: 'LineString',
            coordinates: [
              [6.927, 49.2],
              [6.927, 49.198],
              [6.926, 49.196],
            ],
          },
        });
      }),
    );
    renderEditor('R1');
    await screen.findByLabelText('Latitude');
    await user.click(screen.getByRole('button', { name: 'Tracer' }));
    await user.click(screen.getByRole('button', { name: 'Coller aux rues' }));
    await waitFor(() => {
      expect(posted?.shape?.coordinates).toEqual(drawn.shape.coordinates);
    });
  });

  it('pose un point de passage entre deux arrêts choisis puis l’envoie au recalcul', async () => {
    const user = userEvent.setup();
    let posted: { waypoints?: { lat: number; lng: number; afterStopId?: string }[] } | undefined;
    server.use(
      http.get(`${API}/admin/routes/R1`, () => jsonOk(draftPair)),
      http.post(`${API}/admin/routes/R1/recalculate`, async ({ request }) => {
        posted = (await request.json()) as {
          waypoints?: { lat: number; lng: number; afterStopId?: string }[];
        };
        return jsonOk({
          shape: { type: 'LineString', coordinates: [[6.928, 49.201], [6.927, 49.201], [6.85, 49.11]] },
        });
      }),
    );
    renderEditor('R1');
    expect(await screen.findAllByLabelText('Latitude')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Détour' }));
    await user.selectOptions(screen.getByLabelText('Arrêt de départ'), 'ST1');
    await user.selectOptions(screen.getByLabelText('Arrêt d’arrivée'), 'ST2');
    expect(screen.getByText(/Cliquez sur la rue entre Mairie et École/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Poser le point de passage' }));
    expect(screen.getByText('Point entre Mairie et École')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Recalculer avec détours' }));
    await waitFor(() => {
      expect(posted?.waypoints).toEqual([{ lat: 49.201, lng: 6.927, afterStopId: 'ST1' }]);
    });
  });

  it('refuse de recalculer sans détour (ne reconstruit pas le trajet de base)', async () => {
    const user = userEvent.setup();
    let called = false;
    server.use(
      http.get(`${API}/admin/routes/R1`, () => jsonOk(draftPair)),
      http.post(`${API}/admin/routes/R1/recalculate`, () => {
        called = true;
        return jsonOk({
          shape: { type: 'LineString', coordinates: [[6.9, 49.1], [6.91, 49.12]] },
        });
      }),
    );
    renderEditor('R1');
    await screen.findAllByLabelText('Latitude');
    await user.click(screen.getByRole('button', { name: 'Détour' }));
    await user.click(screen.getByRole('button', { name: 'Recalculer avec détours' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(called).toBe(false);
  });

  it('expose la barre d’outils d’édition au clavier', async () => {
    server.use(http.get(`${API}/admin/routes/R1`, () => jsonOk(draftR1)));
    renderEditor('R1');
    expect(await screen.findByRole('toolbar', { name: 'Modes d’édition' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Déplacer' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('supprime un arrêt du parcours localement', async () => {
    const user = userEvent.setup();
    const three = {
      ...draftPair,
      stops: [
        ...draftPair.stops,
        { stopId: 'ST3', name: 'Terminus', sequence: 3, lat: 49.13, lng: 6.87 },
      ],
    };
    server.use(http.get(`${API}/admin/routes/R1`, () => jsonOk(three)));
    renderEditor('R1');
    expect(await screen.findAllByLabelText('Latitude')).toHaveLength(3);
    const removes = screen.getAllByRole('button', { name: 'Retirer du parcours' });
    await user.click(removes[0]);
    expect(screen.getAllByLabelText('Latitude')).toHaveLength(2);
  });

  it('ajoute un arrêt GTFS depuis la recherche', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`${API}/admin/routes/R1`, () => jsonOk(draftPair)),
      http.get(`${API}/admin/stops`, () =>
        jsonOk([{ stopId: 'ST99', name: 'Nouveau Collège', lat: 49.15, lng: 6.88 }]),
      ),
    );
    renderEditor('R1');
    await screen.findAllByLabelText('Latitude');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));
    await user.type(screen.getByLabelText('Rechercher un arrêt GTFS'), 'coll');
    await user.click(await screen.findByRole('button', { name: 'Nouveau Collège' }));
    expect(screen.getAllByLabelText('Latitude')).toHaveLength(3);
  });
});
