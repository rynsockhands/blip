; Adds blip to "Open with" and to Default apps for videos, without taking any file type over.
!macro blipType EXT
  WriteRegStr HKCU "Software\Classes\.${EXT}\OpenWithProgids" "blip.video" ""
  WriteRegStr HKCU "Software\blip\Capabilities\FileAssociations" ".${EXT}" "blip.video"
  WriteRegStr HKCU "Software\Classes\Applications\blip.exe\SupportedTypes" ".${EXT}" ""
!macroend
!macro unblipType EXT
  DeleteRegValue HKCU "Software\Classes\.${EXT}\OpenWithProgids" "blip.video"
!macroend
!macro customInstall
  WriteRegStr HKCU "Software\Classes\blip.video" "" "Video"
  WriteRegStr HKCU "Software\Classes\blip.video\DefaultIcon" "" "$INSTDIR\blip.exe,0"
  WriteRegStr HKCU "Software\Classes\blip.video\shell\open\command" "" '"$INSTDIR\blip.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\blip.exe" "FriendlyAppName" "blip"
  WriteRegStr HKCU "Software\Classes\Applications\blip.exe\shell\open\command" "" '"$INSTDIR\blip.exe" "%1"'
  WriteRegStr HKCU "Software\blip\Capabilities" "ApplicationName" "blip"
  WriteRegStr HKCU "Software\blip\Capabilities" "ApplicationDescription" "Simple video editor for game clips"
  WriteRegStr HKCU "Software\RegisteredApplications" "blip" "Software\blip\Capabilities"
  !insertmacro blipType "mp4"
  !insertmacro blipType "mkv"
  !insertmacro blipType "mov"
  !insertmacro blipType "webm"
  WriteRegStr HKCU "Software\Classes\.blip" "" "blip.project"
  WriteRegStr HKCU "Software\Classes\blip.project" "" "blip project"
  WriteRegStr HKCU "Software\Classes\blip.project\DefaultIcon" "" "$INSTDIR\blip.exe,0"
  WriteRegStr HKCU "Software\Classes\blip.project\shell\open\command" "" '"$INSTDIR\blip.exe" "%1"'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
!macro customUnInstall
  !insertmacro unblipType "mp4"
  !insertmacro unblipType "mkv"
  !insertmacro unblipType "mov"
  !insertmacro unblipType "webm"
  DeleteRegKey HKCU "Software\Classes\blip.video"
  DeleteRegKey HKCU "Software\Classes\blip.project"
  DeleteRegKey HKCU "Software\Classes\.blip"
  DeleteRegKey HKCU "Software\Classes\Applications\blip.exe"
  DeleteRegKey HKCU "Software\blip"
  DeleteRegValue HKCU "Software\RegisteredApplications" "blip"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
