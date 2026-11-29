const KEY = "frequency.compose-draft.v1";

export type ComposeDraft = {
  track: { id: string; title: string; artists: { name: string }[] } | null;
  moodIds: string[];
  thought: string;
  visibility: "public" | "anonymous" | "private";
};

export function readComposeDraft(): ComposeDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    const draft = value as Partial<ComposeDraft>;
    if (
      typeof draft.thought !== "string" ||
      [...draft.thought].length > 300 ||
      !Array.isArray(draft.moodIds) ||
      draft.moodIds.length > 3 ||
      !draft.moodIds.every((id) => typeof id === "string" && id.length <= 80) ||
      !["public", "anonymous", "private"].includes(draft.visibility ?? "") ||
      (draft.track !== null &&
        (!draft.track ||
          typeof draft.track.id !== "string" ||
          !/^[0-9a-f-]{36}$/i.test(draft.track.id) ||
          typeof draft.track.title !== "string" ||
          draft.track.title.length > 200 ||
          !Array.isArray(draft.track.artists) ||
          draft.track.artists.length > 5 ||
          !draft.track.artists.every(
            (artist) =>
              artist &&
              typeof artist.name === "string" &&
              artist.name.length <= 200,
          )))
    )
      return null;
    return draft as ComposeDraft;
  } catch {
    return null;
  }
}

export function saveComposeDraft(draft: ComposeDraft) {
  try {
    if (!draft.track && draft.moodIds.length === 0 && !draft.thought.trim()) {
      clearComposeDraft();
    } else {
      localStorage.setItem(KEY, JSON.stringify(draft));
    }
  } catch {
    // The form still works when device storage is unavailable.
  }
}

export function clearComposeDraft() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Storage can be disabled by the browser.
  }
}
