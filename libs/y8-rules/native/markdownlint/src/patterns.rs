use std::collections::HashMap;
use std::sync::{Arc, LazyLock, RwLock};

use regex::Regex;

type Compiled = RwLock<HashMap<String, Option<Arc<Regex>>>>;

static COMPILED: LazyLock<Compiled> = LazyLock::new(Default::default);

pub fn cached_regex(pattern: &str) -> Option<Arc<Regex>> {
    if let Some(found) = COMPILED
        .read()
        .ok()
        .and_then(|cache| cache.get(pattern).cloned())
    {
        return found;
    }
    let compiled = Regex::new(pattern).ok().map(Arc::new);
    if let Ok(mut cache) = COMPILED.write() {
        cache.insert(pattern.to_owned(), compiled.clone());
    }
    compiled
}
