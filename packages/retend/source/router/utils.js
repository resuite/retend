/**
 * Builds a concrete URL from a route pattern and a match.
 *
 * Each `:name` or `:name*` segment of the pattern becomes the value of that
 * parameter; a segment whose parameter is not in the match stays as it is.
 * A `*` segment becomes the segment at the same place in the requested path,
 * and a `*` that ends the pattern takes the rest of the requested path.
 *
 * With `includeHashAndSearch`, the match's query and hash are added, and the
 * result is in the form `canonicalizePath` gives. A query or hash in the pattern itself (a redirect to `/new?tab=1`, say) is kept:
 * its parameters replace those of the same name in the match's query, and its
 * hash is used instead of the match's.
 *
 * @param {string} path - The route pattern, or a concrete path.
 * @param {{ params: Map<string, string>, searchQueryParams: URLSearchParams, hash: string | null, path: string }} matchResult - The match: its parameters, query, hash and the path that was requested.
 * @returns {string} The final constructed URL path.
 */
export function constructURL(path, matchResult, includeHashAndSearch = true) {
  const { pathname, search, hash } = splitPath(path);
  const requestedSegments = splitPath(matchResult.path)
    .pathname.split('/')
    .filter(Boolean);

  // Empty pieces (from a leading or trailing `/`) are kept as they are, so the
  // slashes of the pattern are kept too; `index` counts only real segments,
  // the way the matcher does.
  const pieces = pathname.split('/');
  const lastSegment = pieces.findLastIndex(Boolean);
  let index = 0;
  const finalPath = pieces
    .map((piece, pieceIndex) => {
      if (!piece) return piece;
      const segmentIndex = index++;
      if (piece === '*') {
        if (pieceIndex === lastSegment) {
          return requestedSegments.slice(segmentIndex).join('/') || piece;
        }
        return requestedSegments[segmentIndex] ?? piece;
      }
      if (piece.startsWith(':')) {
        const name = piece.endsWith('*') ? piece.slice(1, -1) : piece.slice(1);
        return matchResult.params.get(name) || piece;
      }
      return piece;
    })
    .join('/');

  if (!includeHashAndSearch) {
    return finalPath;
  }

  const query = new URLSearchParams(matchResult.searchQueryParams);
  const patternQuery = new URLSearchParams(search);
  for (const key of new Set(patternQuery.keys())) query.delete(key);
  for (const [key, value] of patternQuery) query.append(key, value);
  const queryString = query.toString();
  const finalHash = hash || matchResult.hash;

  return canonicalizePath(
    `${finalPath}${queryString ? `?${queryString}` : ''}${
      finalHash ? `#${finalHash}` : ''
    }`
  );
}

/**
 * Splits a path into its pathname, query (without `?`) and hash (without
 * `#`). The hash starts at the first `#` and the query at the first `?`
 * before it.
 *
 * @param {string} path
 */
export function splitPath(path) {
  const hashIndex = path.indexOf('#');
  const hash = hashIndex === -1 ? '' : path.slice(hashIndex + 1);
  const beforeHash = hashIndex === -1 ? path : path.slice(0, hashIndex);
  const queryIndex = beforeHash.indexOf('?');
  const search = queryIndex === -1 ? '' : beforeHash.slice(queryIndex + 1);
  const pathname =
    queryIndex === -1 ? beforeHash : beforeHash.slice(0, queryIndex);
  return { pathname, search, hash };
}

/**
 * Writes a path the way the browser reports it once it is in the address bar:
 * percent-encoded, without an empty query or hash. The router keeps and
 * compares full paths in this form only. A `.html` extension is dropped.
 *
 * @param {string} path
 */
export function canonicalizePath(path) {
  // Anything else is not a path on this site; matching it reports the error.
  if (!path.startsWith('/')) return path;
  const url = new URL(`http://localhost${path}`);
  const pathname = url.pathname.replace(/\.html$/, '');
  const search = url.searchParams.toString();
  return `${pathname}${search ? `?${search}` : ''}${url.hash}`;
}

/**
 * Decodes a URI component, leaving it as it is when it is malformed.
 * @param {string} value
 */
export function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
