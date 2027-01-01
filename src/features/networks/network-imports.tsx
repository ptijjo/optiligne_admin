'use client';

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import { useQueryClient } from '@tanstack/react-query';

import {
  FileArchive,
  Upload,
  Loader2,
  CheckCircle2,
  Clock,
  AlertCircle,
} from 'lucide-react';

import {
  Alert,
  AlertDescription,
} from '@/components/ui/alert';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

import { MAX_ARCHIVE_BYTES } from '@/features/networks/api';

import {
  useNetworkImports,
  useUploadNetworkArchive,
} from '@/features/networks/hooks';

import type {
  Network,
  ImportJob,
  ImportJobStatus,
} from '@/features/networks/types';

const statusLabels: Record<ImportJobStatus, string> = {
  pending: 'En attente',
  running: 'En cours',
  succeeded: 'Terminé',
  failed: 'Échec',
};

const errorLabels: Record<string, string> = {
  invalid_archive: 'Archive GTFS invalide.',
  archive_too_large: 'Archive trop volumineuse.',
  import_timeout: "Le délai maximal d'import a été dépassé.",
  import_failed: "Une erreur est survenue pendant l'import.",
};

function formatBytes(bytes: number): string {
  const formatter = new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 1,
  });

  if (bytes >= 1024 * 1024) {
    return `${formatter.format(bytes / (1024 * 1024))} Mio`;
  }

  if (bytes >= 1024) {
    return `${formatter.format(bytes / 1024)} Kio`;
  }

  return `${bytes} octets`;
}

function JobStatus({
  status,
}: {
  status: ImportJobStatus;
}) {
  switch (status) {
    case 'pending':
      return (
        <Badge variant="outline" className="gap-1">
          <Clock className="size-3" />
          {statusLabels[status]}
        </Badge>
      );

    case 'running':
      return (
        <Badge variant="secondary" className="gap-1">
          <Loader2 className="size-3 animate-spin" />
          {statusLabels[status]}
        </Badge>
      );

    case 'succeeded':
      return (
        <Badge
          variant="outline"
          className="gap-1 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
        >
          <CheckCircle2 className="size-3" />
          {statusLabels[status]}
        </Badge>
      );

    case 'failed':
      return (
        <Badge variant="destructive" className="gap-1">
          <AlertCircle className="size-3" />
          {statusLabels[status]}
        </Badge>
      );
  }
}

function ImportJobRow({ job }: { job: ImportJob }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 rounded-xl border border-border/80 bg-card p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-4 sm:p-4">
      <div className="flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground sm:size-11">
        <FileArchive aria-hidden="true" className="size-5" />
      </div>

      <div className="min-w-0 self-center">
        <p className="break-all font-semibold">
          {job.archive_name}
        </p>

        <p className="mt-1 text-xs text-muted-foreground">
          {formatBytes(job.archive_bytes)}
          {' · '}
          {new Date(job.created_at).toLocaleString('fr-FR')}
        </p>
      </div>

      <div className="col-start-2 justify-self-start sm:col-auto sm:justify-self-end">
        <JobStatus status={job.status} />
      </div>

      {job.status === 'running' && (
        <p className="col-span-2 mt-1 text-sm text-muted-foreground sm:col-span-3">
          Traitement des données GTFS en cours…
        </p>
      )}

      {job.status === 'succeeded' && (
        <p className="col-span-2 mt-1 text-sm text-emerald-600 dark:text-emerald-400 sm:col-span-3">
          {job.created_new
            ? 'Nouvelle version importée.'
            : 'Version déjà présente dans le catalogue.'}
        </p>
      )}

      {job.status === 'failed' && (
        <p className="col-span-2 mt-1 text-sm text-destructive sm:col-span-3">
          {errorLabels[job.error_code] ??
            "Impossible de terminer l'import."}
        </p>
      )}
    </div>
  );
}

export function NetworkImports({
  network,
  canEdit,
}: {
  network: Network;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState('');

  const imports = useNetworkImports(network.id);

  const upload = useUploadNetworkArchive(network.id);

  const jobs = imports.data ?? [];

  const hasOpenJob = jobs.some(
    (job) =>
      job.status === 'pending' ||
      job.status === 'running',
  );

  const completedSignature = jobs
    .filter((job) => job.status === 'succeeded')
    .map((job) => `${job.id}:${job.version_id}`)
    .sort()
    .join('|');

  useEffect(() => {
    if (!completedSignature) {
      return;
    }

    void queryClient.invalidateQueries({
      queryKey: ['networks'],
      exact: true,
    });

    void queryClient.invalidateQueries({
      queryKey: ['networks', network.id, 'versions'],
      exact: true,
    });

    // A completed import may create a new official source. Refresh every
    // cached source page for this network, but refetch only active readers.
    void queryClient.invalidateQueries({
      queryKey: ['networks', network.id, 'publications', 'sources'],
      refetchType: 'active',
    });
  }, [completedSignature, network.id, queryClient]);

  function selectFile(selected: File | undefined) {
    setFile(null);
    setFileError('');
    upload.reset();

    if (!canEdit || !selected) {
      return;
    }

    if (!selected.name.toLowerCase().endsWith('.zip')) {
      setFileError('Sélectionnez une archive ZIP.');
      return;
    }

    if (selected.size === 0) {
      setFileError("L'archive est vide.");
      return;
    }

    if (selected.size > MAX_ARCHIVE_BYTES) {
      setFileError("L'archive dépasse 512 Mio.");
      return;
    }

    setFile(selected);
  }

  function submit() {
    if (
      !canEdit ||
      !file ||
      hasOpenJob ||
      upload.isPending ||
      !network.enabled ||
      !imports.isSuccess
    ) {
      return;
    }

    upload.mutate(file, {
      onSuccess: () => {
        setFile(null);

        if (fileInput.current) {
          fileInput.current.value = '';
        }
      },
    });
  }

  const disabled =
    !canEdit ||
    !network.enabled ||
    hasOpenJob ||
    upload.isPending ||
    !imports.isSuccess;

  return (
    <section className="space-y-4">
      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="size-5 text-primary" />
              Importer un GTFS
            </CardTitle>

            <p className="text-sm text-muted-foreground">
              Réseau : {network.name}
            </p>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="rounded-xl border border-dashed p-6">
              <label
                htmlFor="gtfs-archive"
                className="text-sm font-medium"
              >
                Archive GTFS (.zip)
              </label>

              <input
                ref={fileInput}
                id="gtfs-archive"
                type="file"
                accept=".zip,application/zip"
                disabled={disabled}
                onChange={(event) =>
                  selectFile(event.target.files?.[0])
                }
                className="mt-3 block w-full text-sm file:mr-4 file:rounded-md file:border-0 file:bg-muted file:px-4 file:py-2 file:font-medium disabled:opacity-50"
              />

              <p className="mt-3 text-xs text-muted-foreground">
                Format ZIP uniquement — 512 Mio maximum.
              </p>

              {file && (
                <p className="mt-3 break-all text-sm font-medium">
                  {file.name} — {formatBytes(file.size)}
                </p>
              )}
            </div>

            {fileError && (
              <Alert variant="destructive">
                <AlertDescription>
                  {fileError}
                </AlertDescription>
              </Alert>
            )}

            {upload.isError && (
              <Alert variant="destructive">
                <AlertDescription>
                  {upload.error instanceof Error
                    ? upload.error.message
                    : "Impossible d'envoyer l'archive."}
                </AlertDescription>
              </Alert>
            )}

            {hasOpenJob && (
              <Alert>
                <AlertDescription>
                  Un import est déjà en attente ou en cours
                  pour ce réseau.
                </AlertDescription>
              </Alert>
            )}

            {!network.enabled && (
              <Alert>
                <AlertDescription>
                  Ce réseau est désactivé.
                </AlertDescription>
              </Alert>
            )}

            <Button
              type="button"
              onClick={submit}
              disabled={disabled || !file}
              className="w-full sm:w-auto"
            >
              {upload.isPending ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Envoi en cours…
                </>
              ) : (
                <>
                  <Upload className="mr-2 size-4" />
                  Lancer l&apos;import
                </>
              )}
            </Button>

            <p className="text-xs text-muted-foreground">
              L&apos;import s&apos;effectue en arrière-plan.
              Aucune version n&apos;est publiée automatiquement.
            </p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            Historique des imports
          </CardTitle>
        </CardHeader>

        <CardContent
          className="space-y-3"
          aria-live="polite"
        >
          {imports.isPending && (
            <Skeleton className="h-20 rounded-lg" />
          )}

          {imports.isError && (
            <Alert variant="destructive">
              <AlertDescription>
                Impossible de charger les imports.
              </AlertDescription>

              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => void imports.refetch()}
              >
                Réessayer
              </Button>
            </Alert>
          )}

          {imports.isSuccess && jobs.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Aucun import enregistré pour ce réseau.
            </p>
          )}

          {jobs.map((job) => (
            <ImportJobRow
              key={job.id}
              job={job}
            />
          ))}
        </CardContent>
      </Card>
    </section>
  );
}
