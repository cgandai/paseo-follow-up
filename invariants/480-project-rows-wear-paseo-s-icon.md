480. **Project rows wear Paseo's icon** (`project-rows-wear-paseo-s-icon`). Where Follow-up names a project with a mark
   (Home's and the sidebar view's project section heads under Grouping › Project), it draws Paseo 0.21's
   `<ProjectIcon>` (`@getpaseo/plugin/client/ui`), the same icon Paseo's own sidebar shows for that project, from
   Paseo's icon cache (`ProjectMark`, `client/project-icon.tsx`). The project is the first row of the section whose
   Paseo workspace names its `projectId` (`sectionProject`), on that row's host (a row from another host in the merged
   list carries `hostId`, `client/fleet.ts`) or this client's own (`notedHost`). The import is a namespace read
   (`hostProjectIcon`), never a named import, so on Paseo older than 0.21 (no `ProjectIcon`), and while no project or
   host is known, the head keeps Follow-up's initials box, unchanged. 2026-12-15 (the Paseo 0.21 review, item 4).
   Guarded by `tests/project-icon.test.ts` (both host paths and the lookup).
