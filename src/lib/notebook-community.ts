import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  notebookCommunityKey,
  notebookCoverSource,
  notebookQueryKey,
  notebookRpc,
} from "@/lib/notebooks";

export const COMMUNITY_NOTEBOOK_PAGE_SIZE = 24;

const count = z.number().int().nonnegative();
const publicationStatus = z.object({
  publicationId: z.uuid().nullable(),
  publicCount: count,
  excludedCount: count,
});
const communityCatalog = z.object({
  total: count,
  items: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      author: z.string(),
      avatar_path: z.string().nullable().optional(),
      hasCover: z.boolean(),
      questionCount: count,
    }),
  ),
});
const communityPreview = z.object({
  title: z.string(),
  questionCount: count,
  questions: z.array(z.string()),
});
type PublicationStatus = z.infer<typeof publicationStatus>;
export type CommunityNotebook = z.infer<typeof communityCatalog>["items"][number];

const statusKey = (userId: string, id: string) =>
  [...notebookQueryKey(userId), "publication", id] as const;

export function useNotebookPublication(userId: string, id: string) {
  return useQuery({
    queryKey: statusKey(userId, id),
    queryFn: async ({ signal }) =>
      publicationStatus
        .nullable()
        .parse(
          await notebookRpc("notebook_publication_status", userId, { p_notebook_id: id }, signal),
        ),
    retry: false,
  });
}

export function useCommunityNotebooks(userId: string, title: string, page: number) {
  return useQuery({
    queryKey: [...notebookCommunityKey(userId), "catalog", title, page],
    queryFn: async ({ signal }) =>
      communityCatalog.parse(
        await notebookRpc(
          "notebook_community_catalog",
          userId,
          {
            p_title: title,
            p_offset: page * COMMUNITY_NOTEBOOK_PAGE_SIZE,
          },
          signal,
        ),
      ),
    retry: false,
  });
}

export function useCommunityNotebookPreview(userId: string, id: string) {
  return useQuery({
    queryKey: [...notebookCommunityKey(userId), "preview", id],
    queryFn: async ({ signal }) =>
      communityPreview
        .nullable()
        .parse(
          await notebookRpc("notebook_community_preview", userId, { p_publication_id: id }, signal),
        ),
    gcTime: 0,
    retry: false,
  });
}

export function useCommunityNotebookCover(userId: string, id: string, hasCover: boolean) {
  return useQuery({
    queryKey: [...notebookCommunityKey(userId), "cover", id],
    enabled: hasCover,
    queryFn: async ({ signal }) =>
      notebookCoverSource(
        await notebookRpc("notebook_community_cover", userId, { p_publication_id: id }, signal),
      ),
    gcTime: 0,
    retry: false,
  });
}

export function useNotebookPublishing(userId: string, notebookId: string) {
  const client = useQueryClient();
  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: statusKey(userId, notebookId) }),
      client.invalidateQueries({ queryKey: notebookCommunityKey(userId) }),
    ]);
  }
  return {
    async publish(status: PublicationStatus) {
      await notebookRpc("notebook_publish", userId, {
        p_notebook_id: notebookId,
        p_public_count: status.publicCount,
        p_excluded_count: status.excludedCount,
      });
      await refresh();
    },
    async unpublish(publicationId: string) {
      await notebookRpc("notebook_unpublish", userId, {
        p_notebook_id: notebookId,
        p_publication_id: publicationId,
      });
      await refresh();
    },
  };
}

export function useCopyCommunityNotebook(userId: string) {
  const client = useQueryClient();
  return async (publicationId: string) => {
    const id = z
      .uuid()
      .parse(
        await notebookRpc("notebook_community_copy", userId, { p_publication_id: publicationId }),
      );
    await client.invalidateQueries({ queryKey: notebookQueryKey(userId) });
    return id;
  };
}
