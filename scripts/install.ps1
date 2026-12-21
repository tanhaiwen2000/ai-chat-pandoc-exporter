$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression.FileSystem

try {
    $BaseDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    $ExePath = Join-Path $BaseDir "ai-chat-pandoc-host.exe"

    if (-not (Test-Path $ExePath)) {
        throw "未找到 ai-chat-pandoc-host.exe，请确保 install.ps1 与 exe 位于同一目录。"
    }

    # 1. 自动检测本机 Pandoc
    $PandocCmd = Get-Command pandoc -ErrorAction SilentlyContinue
    $PandocExe = $null
    if ($null -ne $PandocCmd) {
        $PandocExe = $PandocCmd.Source
    } elseif (Test-Path "$env:LOCALAPPDATA\Pandoc\pandoc.exe") {
        $PandocExe = "$env:LOCALAPPDATA\Pandoc\pandoc.exe"
    } elseif (Test-Path "C:\Program Files\Pandoc\pandoc.exe") {
        $PandocExe = "C:\Program Files\Pandoc\pandoc.exe"
    } else {
        throw "未检测到 Pandoc，请确认已安装 Pandoc 或将其加入系统 PATH。"
    }
    Write-Host "已检测到 Pandoc: $PandocExe" -ForegroundColor Green

    function New-StyledReferenceDoc {
        param(
            [string]$OutputPath,
            [ValidateSet("grid", "threeline")]
            [string]$StyleType
        )

        & $PandocExe -o $OutputPath --print-default-data-file=reference.docx

        $zip = [System.IO.Compression.ZipFile]::Open($OutputPath, "Update")
        try {
            $entry = $zip.GetEntry("word/styles.xml")
            $reader = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
            [xml]$xml = $reader.ReadToEnd()
            $reader.Close()

            $nsUri = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            $ns = New-Object System.Xml.XmlNamespaceManager($xml.NameTable)
            $ns.AddNamespace("w", $nsUri)

            # 设置中英文字体分离：英文 Times New Roman，中文 微软雅黑
            $rPrDefault = $xml.SelectSingleNode("//w:docDefaults/w:rPrDefault/w:rPr", $ns)
            if ($null -ne $rPrDefault) {
                $rFonts = $rPrDefault.SelectSingleNode("w:rFonts", $ns)
                if ($null -eq $rFonts) {
                    $rFonts = $xml.CreateElement("w", "rFonts", $nsUri)
                    $rPrDefault.PrependChild($rFonts) | Out-Null
                }
                $rFonts.SetAttribute("ascii", $nsUri, "Times New Roman")
                $rFonts.SetAttribute("hAnsi", $nsUri, "Times New Roman")
                $rFonts.SetAttribute("cs", $nsUri, "Times New Roman")
                $rFonts.SetAttribute("eastAsia", $nsUri, "Microsoft YaHei")
            }

            # 配置 Table 样式边框
            $tableStyle = $xml.SelectSingleNode("//w:style[@w:styleId='Table']", $ns)
            if ($null -ne $tableStyle) {
                $tblPr = $tableStyle.SelectSingleNode("w:tblPr", $ns)
                if ($null -eq $tblPr) {
                    $tblPr = $xml.CreateElement("w", "tblPr", $nsUri)
                    $tableStyle.AppendChild($tblPr) | Out-Null
                }

                $oldBorders = $tblPr.SelectSingleNode("w:tblBorders", $ns)
                if ($null -ne $oldBorders) { $tblPr.RemoveChild($oldBorders) | Out-Null }

                $borders = $xml.CreateElement("w", "tblBorders", $nsUri)
                $edges = if ($StyleType -eq "grid") {
                    @(
                        @{ n="top";     v="single"; sz="6"; c="CBD5E1" },
                        @{ n="left";    v="single"; sz="6"; c="CBD5E1" },
                        @{ n="bottom";  v="single"; sz="6"; c="CBD5E1" },
                        @{ n="right";   v="single"; sz="6"; c="CBD5E1" },
                        @{ n="insideH"; v="single"; sz="4"; c="E2E8F0" },
                        @{ n="insideV"; v="single"; sz="4"; c="E2E8F0" }
                    )
                } else {
                    @(
                        @{ n="top";     v="single"; sz="12"; c="000000" },
                        @{ n="left";    v="none";   sz="0";  c="auto"   },
                        @{ n="bottom";  v="single"; sz="12"; c="000000" },
                        @{ n="right";   v="none";   sz="0";  c="auto"   },
                        @{ n="insideH"; v="none";   sz="0";  c="auto"   },
                        @{ n="insideV"; v="none";   sz="0";  c="auto"   }
                    )
                }

                foreach ($e in $edges) {
                    $el = $xml.CreateElement("w", $e.n, $nsUri)
                    $el.SetAttribute("val", $nsUri, $e.v)
                    $el.SetAttribute("sz", $nsUri, $e.sz)
                    $el.SetAttribute("space", $nsUri, "0")
                    $el.SetAttribute("color", $nsUri, $e.c)
                    $borders.AppendChild($el) | Out-Null
                }

                # 严格按 OOXML 顺序插入 tblBorders
                $anchor = $null
                foreach ($tag in @("w:shd", "w:tblLayout", "w:tblCellMar", "w:tblLook")) {
                    $found = $tblPr.SelectSingleNode($tag, $ns)
                    if ($null -ne $found) { $anchor = $found; break }
                }
                if ($null -ne $anchor) {
                    $tblPr.InsertBefore($borders, $anchor) | Out-Null
                } else {
                    $tblPr.AppendChild($borders) | Out-Null
                }

                # 表头条件格式（网格表浅灰底加粗；三线表加粗 + 0.75pt 下边框）
                $firstRow = $tableStyle.SelectSingleNode("w:tblStylePr[@w:type='firstRow']", $ns)
                if ($null -ne $firstRow) { $tableStyle.RemoveChild($firstRow) | Out-Null }

                $firstRow = $xml.CreateElement("w", "tblStylePr", $nsUri)
                $firstRow.SetAttribute("type", $nsUri, "firstRow")
                $rPr = $xml.CreateElement("w", "rPr", $nsUri)
                $b = $xml.CreateElement("w", "b", $nsUri)
                $rPr.AppendChild($b) | Out-Null
                $firstRow.AppendChild($rPr) | Out-Null

                $tcPr = $xml.CreateElement("w", "tcPr", $nsUri)
                if ($StyleType -eq "grid") {
                    $shd = $xml.CreateElement("w", "shd", $nsUri)
                    $shd.SetAttribute("val", $nsUri, "clear")
                    $shd.SetAttribute("color", $nsUri, "auto")
                    $shd.SetAttribute("fill", $nsUri, "F1F5F9")
                    $tcPr.AppendChild($shd) | Out-Null
                } else {
                    $tcBorders = $xml.CreateElement("w", "tcBorders", $nsUri)
                    $bot = $xml.CreateElement("w", "bottom", $nsUri)
                    $bot.SetAttribute("val", $nsUri, "single")
                    $bot.SetAttribute("sz", $nsUri, "6")
                    $bot.SetAttribute("space", $nsUri, "0")
                    $bot.SetAttribute("color", $nsUri, "000000")
                    $tcBorders.AppendChild($bot) | Out-Null
                    $tcPr.AppendChild($tcBorders) | Out-Null
                }
                $firstRow.AppendChild($tcPr) | Out-Null
                $tableStyle.AppendChild($firstRow) | Out-Null
            }

            $entry.Delete()
            $newEntry = $zip.CreateEntry("word/styles.xml")
            $writer = New-Object System.IO.StreamWriter($newEntry.Open(), (New-Object System.Text.UTF8Encoding($false)))
            $xml.Save($writer)
            $writer.Close()
        } finally {
            $zip.Dispose()
        }
    }

    Write-Host "正在生成网格表与学术三线表 Word 模板..." -ForegroundColor Cyan
    New-StyledReferenceDoc -OutputPath (Join-Path $BaseDir "reference-grid.docx") -StyleType "grid"
    New-StyledReferenceDoc -OutputPath (Join-Path $BaseDir "reference-threeline.docx") -StyleType "threeline"

    # 2. 注册 Edge Native Messaging（写入无 BOM 的标准 UTF-8 JSON）
    $ExtId = Read-Host "请粘贴你在 edge://extensions/ 中看到的插件 ID（32位小写字母）"
    $ExtId = $ExtId.Trim()
    if ($ExtId.Length -lt 16) {
        throw "插件 ID 格式不正确，请重新运行脚本。"
    }

    $ManifestPath = Join-Path $BaseDir "com.aichat.pandoc.json"
    $ManifestObj = @{
        name            = "com.aichat.pandoc"
        description     = "Zero-resident Pandoc bridge for AI Chat Exporter"
        path            = $ExePath
        type            = "stdio"
        allowed_origins = @("chrome-extension://$ExtId/")
    }
    $ManifestJson = $ManifestObj | ConvertTo-Json -Depth 3
    [System.IO.File]::WriteAllText($ManifestPath, $ManifestJson, (New-Object System.Text.UTF8Encoding($false)))

    $RegPath = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.aichat.pandoc"
    New-Item -Path $RegPath -Force | Out-Null
    Set-ItemProperty -Path $RegPath -Name "(Default)" -Value $ManifestPath

    Write-Host "`n配置完成！现在刷新 Gemini / ChatGPT / DeepSeek 页面即可点击导出 Word。" -ForegroundColor Green
    Write-Host "提示：你可以直接用 Word 打开本目录的 reference-grid.docx 或 reference-threeline.docx 自定义页边距与字体。" -ForegroundColor Yellow
} catch {
    Write-Host "`n安装出错：$($_.Exception.Message)" -ForegroundColor Red
} finally {
    Write-Host ""
    Read-Host "按回车键退出"
}
