// Lade-Gerüst der Entdecken-Seiten in der Form des Inhalts (Antons Regel: jede Ladefläche als Gerüst, nie ein
// Kreisel). Gleiche Spalten wie ExploreShell: Handy die Liste, ab md Liste links und Kartenfläche rechts.
//   feed  = Startliste (Suchfeld, Regionen, Kartenreihe, Ideen)
//   list  = Regions- und Ideen-Seite (Titelbild, Titel, Raster)

export default function ExploreSkeleton({ variant }: { variant: "feed" | "list" }) {
  return (
    <div className="sg-explore min-h-viewport md:grid md:grid-cols-[var(--sg-explore-list)_minmax(0,1fr)]" aria-busy>
      <div className="min-w-0 pt-[var(--sg-page-top)] md:pt-6">
        {variant === "feed" ? <FeedSkeleton /> : <ListSkeleton />}
      </div>
      <div className="hidden md:sticky md:top-[var(--sg-header-h)] md:block md:h-[calc(100svh-var(--sg-header-h))]">
        <div className="sg-map-loading absolute inset-0">
          <div className="sg-map-shimmer absolute inset-0" />
        </div>
      </div>
    </div>
  );
}

function FeedSkeleton() {
  return (
    <div className="space-y-10">
      <div className="flex gap-2 px-4 md:px-6">
        <div className="sg-skeleton h-11 flex-1 rounded-full" />
        <div className="sg-skeleton h-11 w-24 rounded-full" />
      </div>
      <div>
        <div className="sg-skeleton mx-4 mb-3 h-6 w-40 rounded-lg md:mx-6" />
        <div className="sg-feed-row" data-cols="3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="sg-skeleton aspect-[4/5] w-[40vw] max-w-[180px] rounded-[16px] md:aspect-square lg:aspect-[4/3] md:w-auto md:max-w-none" />
          ))}
        </div>
      </div>
      <div>
        <div className="sg-skeleton mx-4 mb-3 h-6 w-56 rounded-lg md:mx-6" />
        <div className="sg-feed-row">
          {[0, 1].map((i) => (
            <div key={i} className="w-[76vw] max-w-[300px] md:w-auto md:max-w-none">
              <div className="sg-skeleton aspect-[4/3] w-full rounded-[16px]" />
              <div className="sg-skeleton mt-3 h-4 w-2/3 rounded" />
              <div className="sg-skeleton mt-2 h-3 w-5/6 rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div>
      <div className="mb-4 flex items-center justify-between px-4 md:px-6">
        <div className="sg-skeleton h-5 w-24 rounded" />
        <div className="sg-skeleton h-9 w-24 rounded-full" />
      </div>
      <div className="px-4 md:px-6">
        <div className="sg-skeleton aspect-[16/10] w-full rounded-[22px] md:aspect-[21/9]" />
        <div className="sg-skeleton mt-5 h-8 w-1/2 rounded-lg" />
        <div className="sg-skeleton mt-3 h-4 w-3/4 rounded" />
      </div>
      <div className="mt-6 grid grid-cols-2 gap-x-3 gap-y-6 px-4 md:gap-x-4 md:px-6">
        {[0, 1, 2, 3].map((i) => (
          <div key={i}>
            <div className="sg-skeleton aspect-[4/3] w-full rounded-[16px]" />
            <div className="sg-skeleton mt-3 h-4 w-2/3 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}
