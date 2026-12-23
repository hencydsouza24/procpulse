// Bookmarks from before 0.5 look like /#/logs. Imported first, so the router never sees them.
if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1).replace(/^\/keys$/, '/servers'));
