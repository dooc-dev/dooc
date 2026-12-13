/** Self-contained for published readers. Only use for idempotent reads. */
export async function readWithVisibleRetry<T>(
    host: HTMLElement,
    signal: AbortSignal,
    read: () => Promise<T>,
    unavailable?: () => void,
): Promise<T | undefined> {
    let delay = 800;
    let failures = 0;
    while (host.isConnected && !signal.aborted) {
        try {
            const result = await read();
            return host.isConnected && !signal.aborted ? result : undefined;
        } catch {
            if (signal.aborted || !host.isConnected) return;
            if (++failures === 3) unavailable?.();
        }

        // The initial fetch may use a prefetch margin. A retry requires real visibility.
        await new Promise<void>((resolve) => {
            let visible = false;
            let timer: number | undefined;
            const finish = () => {
                clearTimeout(timer);
                observer.disconnect();
                document.removeEventListener("visibilitychange", schedule);
                signal.removeEventListener("abort", finish);
                resolve();
            };
            const schedule = () => {
                clearTimeout(timer);
                if (visible && !document.hidden) timer = window.setTimeout(finish, delay);
            };
            const observer = new IntersectionObserver(
                (entries) => {
                    const entry = entries.at(-1);
                    visible = !!entry?.isIntersecting && entry.intersectionRatio > 0;
                    schedule();
                },
                { threshold: 0.001 },
            );
            signal.addEventListener("abort", finish, { once: true });
            document.addEventListener("visibilitychange", schedule);
            observer.observe(host);
        });
        delay = Math.min(delay * 2, 30_000);
    }
}
