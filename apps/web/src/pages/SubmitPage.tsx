import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TAG_PATTERN, type MediaRef } from '@und3r/core';
import { ArrowLeft, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { PageTitle } from '@/components/layout/AppShell';
import { useToast } from '@/components/ui/Toaster';
import { Button, EmptyState, PageLoader } from '@/components/ui/primitives';
import { VoteCardView } from '@/components/vote/VoteCardView';
import { useI18n } from '@/i18n';
import { api } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import { useSession } from '@/lib/session';

const IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/gif';
const VIDEO_TYPES = 'video/mp4,video/webm,video/quicktime';

function parseTags(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(/[\s,]+/)
        .map((t) => t.replace(/^#/, '').trim())
        .filter((t) => TAG_PATTERN.test(t)),
    ),
  ].slice(0, 6);
}

export function SubmitPage() {
  const { id = '', entryId = '' } = useParams();
  const { m, f, locale } = useI18n();
  const { user } = useSession();
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fileInput = useRef<HTMLInputElement>(null);

  const detail = useQuery({ queryKey: ['tournament', id], queryFn: () => api.tournament(id) });
  const entries = useQuery({
    queryKey: ['tournament', id, 'entries'],
    queryFn: () => api.myEntries(id),
  });
  const entry = entries.data?.items.find((e) => e.id === entryId);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [tagText, setTagText] = useState('');
  const [initialised, setInitialised] = useState(false);

  useEffect(() => {
    if (entry && !initialised) {
      setTitle(entry.submission?.title ?? '');
      setTagText(entry.submission?.tags.join(' ') ?? '');
      setInitialised(true);
    }
  }, [entry, initialised]);

  const objectUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(
    () => () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    },
    [objectUrl],
  );

  const save = useMutation({
    mutationFn: () =>
      api.submitWork(entryId, { file: file!, title: title.trim(), tags: parseTags(tagText) }),
    onSuccess: () => {
      toast.ok(m.submit.done);
      void qc.invalidateQueries({ queryKey: ['tournament', id] });
      navigate(`/t/${id}`);
    },
    onError: (err) => toast.error(errorMessage(err, m)),
  });

  if (detail.isPending || entries.isPending) return <PageLoader />;
  const t = detail.data?.tournament;
  if (!t || !entry || !user) return <EmptyState>{m.errors.not_found}</EmptyState>;

  const video = t.category.mediaType === 'video';
  const closed =
    !(t.status === 'open' || t.status === 'submission') ||
    (t.submissionEndsAt !== null && new Date(t.submissionEndsAt).getTime() <= Date.now());
  const media: MediaRef | null = objectUrl
    ? { url: objectUrl, type: video ? 'video' : 'image', posterUrl: null }
    : (entry.submission?.media ?? null);

  return (
    <div>
      <Link
        to={`/t/${id}`}
        className="mb-3 inline-flex items-center gap-1.5 text-[14px] font-semibold text-slate hover:text-ink"
      >
        <ArrowLeft className="size-4" />
        {t.title}
      </Link>
      <PageTitle title={m.submit.title} />
      <p className="-mt-3 mb-6 text-[16px] font-semibold text-iris-deep">
        {f(m.submit.for, { theme: t.theme })}
      </p>

      {closed ? (
        <EmptyState>{m.submit.closed}</EmptyState>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_480px]">
          <form
            className="panel flex flex-col gap-5 p-6"
            onSubmit={(e) => {
              e.preventDefault();
              if (file && title.trim()) save.mutate();
            }}
          >
            <div>
              <span className="label">{m.submit.file}</span>
              <input
                ref={fileInput}
                type="file"
                accept={video ? VIDEO_TYPES : IMAGE_TYPES}
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                className="flex w-full items-center gap-4 rounded-(--radius-card) border-[2.5px] border-dashed border-ink bg-iris-soft p-5 text-left transition hover:border-iris/50"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl border-[2.5px] border-ink bg-mint text-ink shadow-[3px_3px_0_0_var(--color-ink)]">
                  <Upload className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-display text-[17px] font-semibold">
                    {file ? file.name : entry.submission ? m.submit.change : m.submit.pick}
                  </span>
                  <span className="block text-[13px] text-slate">
                    {video ? m.submit.fileVideo : m.submit.fileImage}
                  </span>
                </span>
              </button>
            </div>
            <label>
              <span className="label">{m.submit.workTitle}</span>
              <input
                className="field"
                value={title}
                maxLength={80}
                placeholder={m.submit.workTitlePlaceholder}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>
            <label>
              <span className="label">{m.submit.tags}</span>
              <input
                className="field"
                value={tagText}
                placeholder={m.submit.tagsPlaceholder}
                onChange={(e) => setTagText(e.target.value)}
              />
              <span className="mt-1.5 block text-[12.5px] text-slate">{m.submit.tagsHint}</span>
            </label>
            {t.submissionEndsAt && (
              <p className="text-[13px] text-slate">
                {f(m.submit.closes, { date: formatDate(t.submissionEndsAt, locale) })}
              </p>
            )}
            <Button
              type="submit"
              variant="go"
              size="lg"
              busy={save.isPending}
              disabled={!file || !title.trim()}
            >
              {save.isPending ? m.submit.working : m.submit.cta}
            </Button>
          </form>

          <div>
            <p className="label mb-3">{m.submit.preview}</p>
            <VoteCardView
              author={user}
              title={title || m.submit.workTitlePlaceholder}
              tags={parseTags(tagText)}
              media={media}
            />
          </div>
        </div>
      )}
    </div>
  );
}
