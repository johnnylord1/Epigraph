// A page that opens a sub-page (Settings · Reader → On-screen controls) leaves it through the title bar's back
// arrow, not a second Back in its header. The page registers how to step up while the sub-page is open.
export const subpageBack = $state<{ handler: (() => void) | null }>({ handler: null });
