#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum LinkKind {
    Inline,
    Reference,
    Collapsed,
    Shortcut,
    Autolink,
    Email,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    Document,
    Paragraph,
    Heading {
        level: u8,
        setext: bool,
    },
    BlockQuote,
    CodeBlock {
        fenced: bool,
        info: String,
    },
    HtmlBlock,
    List {
        ordered: bool,
        start: Option<u64>,
    },
    ListItem,
    FootnoteDefinition {
        label: String,
    },
    Table,
    TableHead,
    TableRow,
    TableCell,
    Emphasis,
    Strong,
    Strikethrough,
    Link {
        link: LinkKind,
        destination: String,
        title: String,
        label: String,
    },
    Image {
        link: LinkKind,
        destination: String,
        title: String,
        label: String,
    },
    Text,
    Code,
    Html,
    InlineHtml,
    SoftBreak,
    HardBreak,
    ThematicBreak,
    Math {
        display: bool,
    },
    MathBlock,
    FootnoteReference {
        label: String,
    },
    TaskListMarker {
        checked: bool,
    },
    Other,
}

impl Kind {
    #[must_use]
    pub const fn tag(&self) -> Tag {
        match self {
            Self::Document => Tag::Document,
            Self::Paragraph => Tag::Paragraph,
            Self::Heading { .. } => Tag::Heading,
            Self::BlockQuote => Tag::BlockQuote,
            Self::CodeBlock { .. } => Tag::CodeBlock,
            Self::HtmlBlock => Tag::HtmlBlock,
            Self::List { .. } => Tag::List,
            Self::ListItem => Tag::ListItem,
            Self::FootnoteDefinition { .. } => Tag::FootnoteDefinition,
            Self::Table => Tag::Table,
            Self::TableHead => Tag::TableHead,
            Self::TableRow => Tag::TableRow,
            Self::TableCell => Tag::TableCell,
            Self::Emphasis => Tag::Emphasis,
            Self::Strong => Tag::Strong,
            Self::Strikethrough => Tag::Strikethrough,
            Self::Link { .. } => Tag::Link,
            Self::Image { .. } => Tag::Image,
            Self::Text => Tag::Text,
            Self::Code => Tag::Code,
            Self::Html => Tag::Html,
            Self::InlineHtml => Tag::InlineHtml,
            Self::SoftBreak => Tag::SoftBreak,
            Self::HardBreak => Tag::HardBreak,
            Self::ThematicBreak => Tag::ThematicBreak,
            Self::Math { .. } => Tag::Math,
            Self::MathBlock => Tag::MathBlock,
            Self::FootnoteReference { .. } => Tag::FootnoteReference,
            Self::TaskListMarker { .. } => Tag::TaskListMarker,
            Self::Other => Tag::Other,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Tag {
    Document,
    Paragraph,
    Heading,
    BlockQuote,
    CodeBlock,
    HtmlBlock,
    List,
    ListItem,
    FootnoteDefinition,
    Table,
    TableHead,
    TableRow,
    TableCell,
    Emphasis,
    Strong,
    Strikethrough,
    Link,
    Image,
    Text,
    Code,
    Html,
    InlineHtml,
    SoftBreak,
    HardBreak,
    ThematicBreak,
    Math,
    MathBlock,
    FootnoteReference,
    TaskListMarker,
    Other,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Kinds(u32);

impl Kinds {
    #[must_use]
    pub const fn of<const N: usize>(tags: [Tag; N]) -> Self {
        let mut kinds = Self(0);
        let mut at = 0;
        while at < N {
            kinds = kinds.with(tags[at]);
            at += 1;
        }
        kinds
    }

    #[must_use]
    pub const fn with(self, tag: Tag) -> Self {
        Self(self.0 | 1 << tag as u32)
    }

    #[must_use]
    pub const fn has(self, tag: Tag) -> bool {
        self.0 >> tag as u32 & 1 == 1
    }

    #[must_use]
    pub const fn meets(self, other: Self) -> bool {
        self.0 & other.0 != 0
    }
}

impl From<Tag> for Kinds {
    fn from(tag: Tag) -> Self {
        Self::of([tag])
    }
}

impl<const N: usize> From<[Tag; N]> for Kinds {
    fn from(tags: [Tag; N]) -> Self {
        Self::of(tags)
    }
}
