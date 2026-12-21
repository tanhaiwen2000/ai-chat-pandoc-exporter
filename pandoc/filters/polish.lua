function RawInline(el)
  if el.format == 'html' and el.text:match('^%s*<br%s*/?>%s*$') then
    return pandoc.LineBreak()
  end
end
