import { action, byId, icon, ui } from "./controls.ts";
import type { Hierarchy } from "./hierarchy.ts";
import type { Session, Item } from "./types.ts";

/** Display the parent graph, with disclosure, filtering and reparenting. */
export function tree(
  session: Session,
  edit: Hierarchy,
  add: HTMLButtonElement,
  focus: () => void,
  settings: () => void,
) {
  const list = byId("items");
  const root = byId("root");
  const collapsed = new Set<string>();
  const search = ui("input", "search");
  search.type = "search";
  search.placeholder = "Find objects";
  search.ariaLabel = "Find objects";
  search.hidden = true;
  search.oninput = draw;
  const toggle = action(
    "Scene",
    () => {
      list.hidden = !list.hidden;
      toggle.setAttribute("aria-expanded", String(!list.hidden));
    },
    "layers",
    true,
  );
  toggle.prepend(icon("down", 15));
  toggle.setAttribute("aria-expanded", "true");
  root.append(
    toggle,
    action(
      "Search objects",
      () => {
        search.hidden = !search.hidden;
        if (search.hidden) {
          search.value = "";
          draw();
        } else search.focus();
      },
      "search",
    ),
    action("Scene settings", settings, "settings"),
    add,
  );
  root.after(search);
  let dragged: Item | undefined;
  function destination(el: HTMLElement, parentId?: string) {
    el.ondragover = (e) => {
      if (!dragged) return;
      e.preventDefault();
      el.classList.add("drop");
    };
    el.ondragleave = () => el.classList.remove("drop");
    el.ondrop = (e) => {
      if (!dragged) return;
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove("drop");
      if (parentId) collapsed.delete(parentId);
      edit.reparent(dragged, parentId);
      dragged = undefined;
    };
  }
  destination(root);
  let last: string | undefined;
  let lastClick: { id: string; at: number } | undefined;
  function draw() {
    const selected = edit.selected();
    const query = search.value.toLowerCase();
    const branch = new Map<string | undefined, Item[]>();
    for (const item of session.items) {
      if (!branch.has(item.parentId)) branch.set(item.parentId, []);
      branch.get(item.parentId)!.push(item);
    }
    const activeId = session.selected?.id;
    if (last !== activeId && activeId) {
      let ancestor = session.selected?.parentId;
      while (ancestor) {
        collapsed.delete(ancestor);
        ancestor = session.items.find((it) => it.id === ancestor)?.parentId;
      }
      list.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      if (!session.selected?.name.toLowerCase().includes(query))
        search.value = "";
    }
    const markup = document.createDocumentFragment();
    const rows = new Map<string, HTMLElement>();
    function drawItem(item: Item, depth: number) {
      const line = ui("div", "item");
      line.style.paddingLeft = String(28 + Math.min(depth, 5) * 14) + "px";
      line.draggable = true;
      line.ondragstart = (e) => {
        dragged = item;
        e.dataTransfer?.setData("text/plain", item.id);
      };
      line.ondragend = () => {
        dragged = undefined;
      };
      destination(line, item.id);
      const kind = item.kind;
      const choose = action(
        item.name,
        () => edit.select(item.id),
        kind === "Group"
          ? "folder"
          : kind.endsWith(" Light")
            ? "light"
            : kind.endsWith(" Camera")
              ? "camera"
              : "cube",
      );
      choose.replaceChildren(choose.firstChild!, ui("span", "", item.name));
      choose.onclick = (e) => {
        const extend = e.ctrlKey || e.metaKey || e.shiftKey;
        edit.select(item.id, extend);
        // Selection redraws the tree, so the second click may target a new DOM node.
        if (
          !extend &&
          e.detail &&
          lastClick?.id === item.id &&
          e.timeStamp - lastClick.at < 400
        ) {
          focus();
          lastClick = undefined;
        } else
          lastClick = extend ? undefined : { id: item.id, at: e.timeStamp };
      };
      choose.title = item.name + " · " + kind;

      choose.setAttribute("aria-pressed", String(selected.has(item.id)));
      const eye = action(
        (item.visible ? "Hide " : "Show ") + item.name,
        () =>
          session.update(
            { ...item, visible: !item.visible },
            "Toggle " + item.name,
          ),
        item.visible ? "eye" : "hide",
      );
      line.classList.toggle("selected", selected.has(item.id));
      line.classList.toggle("muted", !item.visible);
      line.append(choose, eye);
      rows.set(item.id, line);
      markup.append(line);
      const children = branch.get(item.id);
      if (!children || search.value) return;
      const expand = action(
        (collapsed.has(item.id) ? "Expand " : "Collapse ") + item.name,
        () => {
          if (!collapsed.delete(item.id)) collapsed.add(item.id);
          draw();
        },
        "down",
      );
      expand.className = "disclosure";
      expand.style.left = String(6 + Math.min(depth, 5) * 14) + "px";
      expand.setAttribute("aria-expanded", String(!collapsed.has(item.id)));
      line.append(expand);
      if (!collapsed.has(item.id))
        for (const child of children) drawItem(child, depth + 1);
    }
    if (search.value) {
      for (const item of session.items)
        if (item.name.toLowerCase().includes(query)) drawItem(item, 0);
      if (!rows.size) markup.append(ui("p", "empty", "No matching objects"));
    } else for (const item of branch.get(undefined) ?? []) drawItem(item, 0);
    list.replaceChildren(markup);
    if (activeId && last !== activeId) {
      const line = rows.get(activeId);
      if (
        line &&
        (line.offsetTop < list.scrollTop ||
          line.offsetTop + line.offsetHeight >
            list.scrollTop + list.clientHeight)
      )
        list.scrollTop = line.offsetTop;
    }
    last = activeId;
  }
  return draw;
}
