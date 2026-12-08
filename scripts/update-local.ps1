# Kich ban cap nhat tin tuc truc tiep tren Windows (khong can cai Python/Node)
$ErrorActionPreference = "Continue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Web

$rootDir = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $rootDir "config\sources.json"
$dataDir = Join-Path $rootDir "data"
$archiveDir = Join-Path $dataDir "archive"

New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
New-Item -ItemType Directory -Force -Path $archiveDir | Out-Null

$config = Get-Content -Path $configPath -Raw -Encoding UTF8 | ConvertFrom-Json
$maxPerFeed = [int]$config.max_items_per_feed
$maxTotal = [int]$config.max_total_items

function Clean-HtmlText([string]$raw) {
  if ([string]::IsNullOrWhiteSpace($raw)) { return "" }
  $t = [System.Web.HttpUtility]::HtmlDecode($raw)
  $t = [regex]::Replace($t, "<script[\s\S]*?</script>", " ", "IgnoreCase")
  $t = [regex]::Replace($t, "<style[\s\S]*?</style>", " ", "IgnoreCase")
  $t = [regex]::Replace($t, "<[^>]+>", " ")
  $t = [regex]::Replace($t, "\s+", " ").Trim()
  return $t
}

function Extract-ImageUrl($item, [string]$rawDesc) {
  if ($item.enclosure -and $item.enclosure.url) {
    return [string]$item.enclosure.url
  }
  if (-not [string]::IsNullOrWhiteSpace($rawDesc)) {
    $m = [regex]::Match($rawDesc, '<img[^>]+src=["'']([^"'']+)["'']', "IgnoreCase")
    if ($m.Success -and $m.Groups[1].Value.StartsWith("http")) {
      return $m.Groups[1].Value
    }
  }
  return ""
}

function Parse-PubDate([string]$rawDate) {
  if (-not [string]::IsNullOrWhiteSpace($rawDate)) {
    try {
      $dto = [System.DateTimeOffset]::Parse($rawDate.Trim())
      return $dto.ToOffset([TimeSpan]::FromHours(7))
    } catch {}
  }
  return [System.DateTimeOffset]::Now.ToOffset([TimeSpan]::FromHours(7))
}

function Get-TitleWords([string]$title) {
  $clean = [regex]::Replace($title.ToLower(), "[^\p{L}\p{N}\s]", " ")
  $words = $clean -split "\s+" | Where-Object { $_.Length -gt 2 } | Select-Object -Unique
  return @($words)
}

function Test-SimilarTitle([string]$t1, [string]$t2) {
  $w1 = Get-TitleWords $t1
  $w2 = Get-TitleWords $t2
  if ($w1.Count -eq 0 -or $w2.Count -eq 0) { return $false }
  $inter = ($w1 | Where-Object { $w2 -contains $_ }).Count
  $union = ($w1 + $w2 | Select-Object -Unique).Count
  return (($inter / $union) -ge 0.58)
}

$allArticles = New-Object System.Collections.ArrayList

foreach ($feed in $config.feeds) {
  try {
    $req = [System.Net.HttpWebRequest]::Create($feed.url)
    $req.UserAgent = "Mozilla/5.0 (compatible; VNNewsDigestBot/1.0)"
    $req.Timeout = 15000
    $req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
    $resp = $req.GetResponse()
    $stream = $resp.GetResponseStream()
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
    $xmlRaw = $reader.ReadToEnd()
    $reader.Close()
    $resp.Close()
    $startIdx = $xmlRaw.IndexOf("<")
    if ($startIdx -gt 0) { $xmlRaw = $xmlRaw.Substring($startIdx) }
    [xml]$doc = $xmlRaw

    $items = $doc.SelectNodes("//item")
    $count = 0
    foreach ($item in $items) {
      if ($count -ge $maxPerFeed) { break }
      $titleNode = $item.SelectSingleNode("title")
      $linkNode = $item.SelectSingleNode("link")
      $descNode = $item.SelectSingleNode("description")
      $pubNode = $item.SelectSingleNode("pubDate")

      $title = Clean-HtmlText $(if ($titleNode) { $titleNode.InnerText } else { "" })
      $link = $(if ($linkNode) { $linkNode.InnerText.Trim() } else { "" })
      $rawDesc = $(if ($descNode) { $descNode.InnerText } else { "" })
      $desc = Clean-HtmlText $rawDesc
      $pubRaw = $(if ($pubNode) { $pubNode.InnerText } else { "" })

      if ([string]::IsNullOrWhiteSpace($title) -or [string]::IsNullOrWhiteSpace($link)) { continue }

      $title = [regex]::Replace($title, "\s*-\s*(Báo Công an nhân dân|CAND).*$", "", "IgnoreCase").Trim()
      if ($desc.Length -gt 280) { $desc = $desc.Substring(0, 277).TrimEnd() + "..." }
      if ([string]::IsNullOrWhiteSpace($desc)) { $desc = $title }

      $pubDto = Parse-PubDate $pubRaw
      $img = Extract-ImageUrl $item $rawDesc

      [void]$allArticles.Add([PSCustomObject]@{
        id              = ""
        title           = $title
        summary         = $desc
        bullets         = @()
        link            = $link
        source          = [string]$feed.source
        short           = [string]$feed.short
        category        = [string]$feed.category
        priority        = [int]$feed.priority
        image           = $img
        published_at    = $pubDto.ToString("yyyy-MM-ddTHH:mm:sszzz")
        published_label = $pubDto.ToString("HH:mm dd/MM/yyyy")
        related_sources = @()
      })
      $count++
    }
    Write-Output ("+ " + $feed.source + " (" + $feed.category + "): " + $count + " tin")
  } catch {
    Write-Output ("! Bo qua " + $feed.source + " (" + $feed.url + "): " + $_.Exception.Message)
  }
}

# Sap xep moi nhat truoc va gop tin trung
$sorted = $allArticles | Sort-Object -Property @{ Expression = "published_at"; Descending = $true }, @{ Expression = "priority"; Descending = $false }
$seenLinks = @{}
$merged = New-Object System.Collections.ArrayList

foreach ($art in $sorted) {
  $normLink = ($art.link -split "\?")[0].TrimEnd("/")
  if ($seenLinks.ContainsKey($normLink)) { continue }

  $dup = $null
  foreach ($ex in $merged) {
    if (Test-SimilarTitle $art.title $ex.title) {
      $dup = $ex
      break
    }
  }

  if ($null -ne $dup) {
    $existingSources = @($dup.source) + @($dup.related_sources | ForEach-Object { $_.source })
    if (($existingSources -notcontains $art.source) -and ($dup.related_sources.Count -lt 3)) {
      $dup.related_sources += [PSCustomObject]@{ source = $art.source; link = $art.link }
    }
    continue
  }

  $seenLinks[$normLink] = $true
  [void]$merged.Add($art)
}

# Can bang 3 chuyen muc
$perCat = [Math]::Max(12, [int]($maxTotal / 3))
$selected = @()
foreach ($cat in @("chinh-tri", "xa-hoi", "phap-luat")) {
  $selected += ($merged | Where-Object { $_.category -eq $cat } | Select-Object -First $perCat)
}
$selected = @($selected | Sort-Object -Property published_at -Descending | Select-Object -First $maxTotal)

for ($i = 0; $i -lt $selected.Count; $i++) {
  $selected[$i].id = ("art-{0:D3}" -f ($i + 1))
}

# Chon 5 tin noi bat (deu 3 chuyen muc)
$highlights = @()
$pickedIds = @{}
foreach ($cat in @("chinh-tri", "xa-hoi", "phap-luat")) {
  $first = $selected | Where-Object { $_.category -eq $cat -and -not $pickedIds.ContainsKey($_.id) } | Select-Object -First 1
  if ($first) {
    $highlights += $first
    $pickedIds[$first.id] = $true
  }
}
foreach ($art in $selected) {
  if ($highlights.Count -ge 5) { break }
  if (-not $pickedIds.ContainsKey($art.id)) {
    $highlights += $art
    $pickedIds[$art.id] = $true
  }
}

$nowVn = [System.DateTimeOffset]::Now.ToOffset([TimeSpan]::FromHours(7))
$activeSources = @($selected | ForEach-Object { $_.source } | Sort-Object -Unique)
$cChinhTri = @($selected | Where-Object { $_.category -eq "chinh-tri" }).Count
$cXaHoi = @($selected | Where-Object { $_.category -eq "xa-hoi" }).Count
$cPhapLuat = @($selected | Where-Object { $_.category -eq "phap-luat" }).Count

$digest = [PSCustomObject]@{
  site_title     = [string]$config.site_title
  date           = $nowVn.ToString("yyyy-MM-dd")
  date_label     = $nowVn.ToString("dd/MM/yyyy")
  updated_at     = $nowVn.ToString("yyyy-MM-ddTHH:mm:sszzz")
  updated_label  = $nowVn.ToString("HH:mm 'ngày' dd/MM/yyyy '(GMT+7)'")
  ai_enabled     = $false
  daily_overview = "Cập nhật tự động $($selected.Count) tin tức mới nhất từ $($activeSources.Count) cơ quan báo chí chính thống gồm $cChinhTri tin Chính trị – Chính sách, $cXaHoi tin Xã hội – Dân sinh và $cPhapLuat tin Pháp luật – An ninh."
  counts         = [PSCustomObject]@{
    total      = $selected.Count
    "chinh-tri" = $cChinhTri
    "xa-hoi"   = $cXaHoi
    "phap-luat" = $cPhapLuat
  }
  sources        = $activeSources
  categories     = $config.categories
  highlights     = @($highlights | ForEach-Object {
    [PSCustomObject]@{
      id              = $_.id
      title           = $_.title
      summary         = $_.summary
      category        = $_.category
      source          = $_.source
      link            = $_.link
      published_label = $_.published_label
    }
  })
  articles       = $selected
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$jsonStr = $digest | ConvertTo-Json -Depth 8
[System.IO.File]::WriteAllText((Join-Path $dataDir "latest.json"), $jsonStr, $utf8NoBom)
[System.IO.File]::WriteAllText((Join-Path $dataDir "latest.js"), ("window.__VN_DIGEST_DATA__ = " + $jsonStr + ";`n"), $utf8NoBom)
[System.IO.File]::WriteAllText((Join-Path $archiveDir ($digest.date + ".json")), $jsonStr, $utf8NoBom)

$dates = @(Get-ChildItem -Path $archiveDir -Filter "*.json" | ForEach-Object { $_.BaseName } | Sort-Object -Descending | Select-Object -First 60)
$idxJson = ([PSCustomObject]@{ dates = $dates }) | ConvertTo-Json -Depth 3
[System.IO.File]::WriteAllText((Join-Path $dataDir "archive_index.json"), $idxJson, $utf8NoBom)

Write-Output ("DONE | Tong cong " + $selected.Count + " tin tu " + $activeSources.Count + " nguon bao chinh thong.")
