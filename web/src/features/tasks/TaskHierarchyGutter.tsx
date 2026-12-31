export function TaskHierarchyGutter({ depth }: { depth: number }) {
  return (
    <div
      aria-hidden="true"
      className="flex shrink-0 self-stretch items-stretch"
      style={{ width: depth * 18 }}
    >
      {Array.from({ length: depth }).map((_, index) => {
        const isLast = index === depth - 1;
        return (
          <div key={index} className="relative h-full w-[18px] shrink-0">
            {isLast ? (
              <>
                <div className="absolute bottom-1/2 left-1/2 top-0 w-px -translate-x-1/2 bg-[#E6D8CC]" />
                <div className="absolute left-1/2 top-1/2 h-px w-[12px] -translate-y-1/2 bg-[#E6D8CC]" />
              </>
            ) : (
              <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[#F0E5DB]" />
            )}
          </div>
        );
      })}
    </div>
  );
}
