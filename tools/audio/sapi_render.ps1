# Renders text with the Windows built-in speech voices. Called by make_voices.mjs.
# Input: a JSON file with [{ "out": "path.wav", "voice": "Microsoft Zira Desktop", "rate": -1, "text": "..." }]
param([Parameter(Mandatory = $true)][string]$Jobs)
Add-Type -AssemblyName System.Speech
$list = Get-Content -Raw -Encoding UTF8 $Jobs | ConvertFrom-Json
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(44100, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
foreach ($job in $list) {
  $synth.SelectVoice($job.voice)
  $synth.Rate = [int]$job.rate
  $synth.SetOutputToWaveFile($job.out, $format)
  $synth.Speak([string]$job.text)
  $synth.SetOutputToNull()
}
$synth.Dispose()
Write-Output ("rendered " + $list.Count)
