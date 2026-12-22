// Hosted CI fixture only: two newly created synthetic files. No real host
// records, ACL modification of existing files, arbitrary code or policy changes.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <sddl.h>
#include <objbase.h>
#include <iostream>
#include <string>
#include <vector>
#include <stdexcept>
struct Handle{
  HANDLE h=nullptr;
  explicit Handle(HANDLE v=nullptr):h(v){}
  Handle(const Handle&)=delete;
  Handle& operator=(const Handle&)=delete;
  ~Handle(){if(h&&h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
};
struct Local{
  HLOCAL p=nullptr;
  ~Local(){if(p)LocalFree(p);}
};
static void require(bool ok,const char* msg){
  if(!ok)throw std::runtime_error(std::string(msg)+": "+std::to_string(GetLastError()));
}
struct Fixture{
  std::wstring dir,shared,protectedFile,executable;
  bool dirMade=false,sharedMade=false,protectedMade=false,exeMade=false;
  ~Fixture(){
    if(exeMade)DeleteFileW(executable.c_str());
    if(sharedMade)DeleteFileW(shared.c_str());
    if(protectedMade)DeleteFileW(protectedFile.c_str());
    if(dirMade)RemoveDirectoryW(dir.c_str());
  }
  void clean(){
    require(DeleteFileW(executable.c_str())!=0,"delete disposable executable");exeMade=false;
    require(DeleteFileW(shared.c_str())!=0,"delete shared fixture");sharedMade=false;
    require(DeleteFileW(protectedFile.c_str())!=0,"delete protected fixture");protectedMade=false;
    require(RemoveDirectoryW(dir.c_str())!=0,"remove fixture directory");dirMade=false;
  }
};
static void makeFixture(const std::wstring& path,const std::wstring& sddl,bool& made){
  PSECURITY_DESCRIPTOR sd=nullptr;
  require(ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.c_str(),SDDL_REVISION_1,&sd,nullptr)!=0,"make fixture ACL");
  Local memory{sd};
  SECURITY_ATTRIBUTES sa{sizeof(sa),sd,FALSE};
  Handle file(CreateFileW(path.c_str(),GENERIC_WRITE,0,&sa,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr));
  require(file.h!=INVALID_HANDLE_VALUE,"create new fixture only");
  made=true;
  const char marker='S';DWORD count=0;
  require(WriteFile(file.h,&marker,1,&count,nullptr)!=0&&count==1,"write synthetic marker");
}
struct AccessResult{bool opened;DWORD error;};
static AccessResult probe(const std::wstring& path,DWORD access){
  Handle file(CreateFileW(path.c_str(),access,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
  if(file.h==INVALID_HANDLE_VALUE)return {false,GetLastError()};
  return {true,ERROR_SUCCESS};
}
struct Impersonation{
  bool active=false;
  ~Impersonation(){if(active&&!RevertToSelf())ExitProcess(91);}
  void finish(){if(active&&!RevertToSelf())ExitProcess(91);active=false;}
};
// New noninteractive station and desktop only. Never modify the ACL of the
// existing session, switch the visible desktop, or reuse a named object.
struct PrivateDesktop {
  HWINSTA station=nullptr,originalStation=nullptr;
  HDESK desktop=nullptr,originalDesktop=nullptr;
  bool stationChanged=false;
  std::wstring target;
  void restore(){
    if(!stationChanged)return;
    if(!SetProcessWindowStation(originalStation))ExitProcess(98);
    if(GetThreadDesktop(GetCurrentThreadId())!=originalDesktop&&
       !SetThreadDesktop(originalDesktop))ExitProcess(98);
    stationChanged=false;
  }
  ~PrivateDesktop(){
    restore();
    if(desktop)CloseDesktop(desktop);
    if(station)CloseWindowStation(station);
  }
  void create(const std::wstring& unique,const std::wstring& base){
    originalStation=GetProcessWindowStation();
    originalDesktop=GetThreadDesktop(GetCurrentThreadId());
    require(originalStation&&originalDesktop,"read original private supervisor context");
    PSECURITY_DESCRIPTOR sd=nullptr;
    // Grants apply ONLY to these newly created disposable GUI objects.
    const std::wstring acl=base+L"(A;;GA;;;RC)";
    require(ConvertStringSecurityDescriptorToSecurityDescriptorW(acl.c_str(),SDDL_REVISION_1,&sd,nullptr)!=0,"private desktop ACL");
    Local memory{sd};
    SECURITY_ATTRIBUTES sa{sizeof(sa),sd,FALSE};
    SetLastError(ERROR_SUCCESS);
    station=CreateWindowStationW(unique.c_str(),0,WINSTA_ALL_ACCESS,&sa);
    const DWORD status=GetLastError();
    require(station!=nullptr&&status!=ERROR_ALREADY_EXISTS,"create unique noninteractive station");
    require(SetProcessWindowStation(station)!=0,"select disposable station in supervisor only");
    stationChanged=true;
    SetLastError(ERROR_SUCCESS);
    desktop=CreateDesktopW(L"fixture",nullptr,nullptr,0,GENERIC_ALL,&sa);
    const DWORD desktopStatus=GetLastError();
    restore();
    require(desktop!=nullptr&&desktopStatus!=ERROR_ALREADY_EXISTS,"create unique private desktop");
    target=unique+L"\\fixture";
  }
  void clean(){
    restore();
    require(CloseDesktop(desktop)!=0,"close private desktop");desktop=nullptr;
    require(CloseWindowStation(station)!=0,"close private station");station=nullptr;
  }
};
// Diagnostic handles only. Never read contents or change system ACLs.
// File-open decisions are not equivalent to image-loader initialization.
static void observeLoaderAccess(const Fixture& f,HANDLE restricted){
  wchar_t system[32768]{};
  const UINT n=GetSystemDirectoryW(system,32768);
  require(n>0&&n<32768,"system directory lookup");
  struct Candidate{const char* label;std::wstring path;};
  const Candidate candidates[]={
    {"fixture_image",f.executable},
    {"ntdll",std::wstring(system)+L"\\ntdll.dll"},
    {"kernel32",std::wstring(system)+L"\\kernel32.dll"},
    {"kernelbase",std::wstring(system)+L"\\KernelBase.dll"},
    {"advapi32",std::wstring(system)+L"\\advapi32.dll"}
  };
  for(bool restrictedContext:{false,true}){
    Impersonation scope;
    if(restrictedContext){
      require(ImpersonateLoggedOnUser(restricted)!=0,"diagnostic impersonation");
      scope.active=true;
    }
    for(const auto& item:candidates){
      const auto result=probe(item.path,FILE_READ_DATA|FILE_EXECUTE);
      std::cout<<"{\"schema\":\"evercraft.saban.windows-loader-access-observation.v1\",\"object\":\""
        <<item.label<<"\",\"restricted_thread\":"<<(restrictedContext?"true":"false")
        <<",\"read_execute_open_allowed\":"<<(result.opened?"true":"false")
        <<",\"win32_error\":"<<result.error
        <<",\"loader_initialization_proven\":false,\"execution_authorized\":false}"<<std::endl;
    }
    scope.finish();
  }
}
static void proveRestrictedProcess(Fixture& f,HANDLE restricted,const std::wstring& base){
  wchar_t self[32768]{};
  const DWORD n=GetModuleFileNameW(nullptr,self,32768);
  require(n>0&&n<32768,"own executable path");
  const std::wstring ownPath(self);
  const auto separator=ownPath.find_last_of(L"\\/");
  require(separator!=std::wstring::npos,"fixed child build directory");
  const auto childPath=ownPath.substr(0,separator+1)+L"restricted-file-child.exe";
  f.executable=f.dir+L"\\fixture-child.exe";
  require(CopyFileW(childPath.c_str(),f.executable.c_str(),TRUE)!=0,"create disposable fixed child copy");
  f.exeMade=true;
  PSECURITY_DESCRIPTOR sd=nullptr;
  const std::wstring executableAcl=base+L"(A;;FRFX;;;RC)";
  require(ConvertStringSecurityDescriptorToSecurityDescriptorW(executableAcl.c_str(),SDDL_REVISION_1,&sd,nullptr)!=0,"disposable executable ACL");
  Local memory{sd};
  require(SetFileSecurityW(f.executable.c_str(),DACL_SECURITY_INFORMATION|PROTECTED_DACL_SECURITY_INFORMATION,sd)!=0,"set ACL on disposable copy only");
  observeLoaderAccess(f,restricted);
  Handle job(CreateJobObjectW(nullptr,nullptr));
  require(job.h!=nullptr,"create restricted child job");
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  limits.BasicLimitInformation.ActiveProcessLimit=1;
  limits.JobMemoryLimit=256ull*1024*1024;
  require(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&limits,sizeof(limits))!=0,"set restricted child job limits");
  std::wstring cmd=L"\""+f.executable+L"\"";
  PrivateDesktop privateDesktop;
  const auto split=f.dir.find_last_of(L"\\/");
  require(split!=std::wstring::npos,"fixture station name");
  privateDesktop.create(f.dir.substr(split+1),base);
  STARTUPINFOW si{};si.cb=sizeof(si);si.lpDesktop=privateDesktop.target.data();
  // Supply only two OS path variables, never the caller's environment.
  // Preserve the same restricted SID and all fixture ACLs.
  wchar_t windows[32768]{};
  const UINT wn=GetWindowsDirectoryW(windows,32768);
  require(wn>0&&wn<32768,"OS path lookup");
  std::wstring environment=L"SystemRoot="+std::wstring(windows);
  environment.push_back(L'\0');
  environment+=L"windir="+std::wstring(windows);
  environment.push_back(L'\0');
  environment.push_back(L'\0');
  // Matched control changes only the primary security context and the fixed
  // expectation argument. Same image, directory, desktop, environment and job.
  // Never use the unrestricted control as a production fallback.
  auto run=[&](bool positive){
    std::wstring launchCmd=cmd;
    if(positive)launchCmd+=L" --fixture-positive-control";
    PROCESS_INFORMATION result{};
    const DWORD flags=CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT;
    const BOOL launched=positive?
      CreateProcessW(f.executable.c_str(),launchCmd.data(),nullptr,nullptr,FALSE,
        flags,environment.data(),f.dir.c_str(),&si,&result):
      CreateProcessAsUserW(restricted,f.executable.c_str(),launchCmd.data(),nullptr,nullptr,FALSE,
        flags,environment.data(),f.dir.c_str(),&si,&result);
    require(launched!=0,positive?"launch matched positive control":"launch restricted primary process");
    Handle process(result.hProcess),thread(result.hThread);
    try{
      require(AssignProcessToJobObject(job.h,process.h)!=0,"assign fixed child");
      BOOL member=FALSE;
      require(IsProcessInJob(process.h,job.h,&member)!=0&&member,"verify fixed child membership");
      HANDLE raw=nullptr;
      require(OpenProcessToken(process.h,TOKEN_QUERY,&raw)!=0,"supervisor read child primary token");
      Handle primary(raw);
      TOKEN_TYPE type{};DWORD count=0;
      require(GetTokenInformation(primary.h,TokenType,&type,sizeof(type),&count)!=0&&
        type==TokenPrimary&&(IsTokenRestricted(primary.h)!=0)!=positive,"supervisor primary token expectation");
      require(ResumeThread(thread.h)!=static_cast<DWORD>(-1),"resume fixed child");
      require(WaitForSingleObject(process.h,5000)==WAIT_OBJECT_0,"fixed child timeout");
      DWORD exitCode=0;
      require(GetExitCodeProcess(process.h,&exitCode)!=0,"read fixed child outcome");
      std::cout<<"{\"schema\":\"evercraft.saban.windows-primary-startup-observation.v1\",\"matched_unrestricted_control\":"
        <<(positive?"true":"false")<<",\"primary_token_restricted\":"<<(positive?"false":"true")
        <<",\"exit_code\":"<<exitCode<<",\"execution_authorized\":false}"<<std::endl;
      if(exitCode!=0)throw std::runtime_error(std::string(positive?"matched control":"restricted child")+" exit "+std::to_string(exitCode));
      JOBOBJECT_BASIC_ACCOUNTING_INFORMATION accounting{};
      bool empty=false;
      for(int i=0;i<50;++i){
        require(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&accounting,sizeof(accounting),nullptr)!=0,"fixed job cleanup accounting");
        if(accounting.ActiveProcesses==0){empty=true;break;}
        Sleep(20);
      }
      require(empty,"fixed job remains populated");
    }catch(...){
      if(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT){
        TerminateProcess(process.h,78);WaitForSingleObject(process.h,5000);
      }
      throw;
    }
  };
  run(true);
  run(false);
  privateDesktop.clean();
}
int wmain(int argc,wchar_t**){
  if(argc!=1)return 2;
  try{
    HANDLE raw=nullptr;
    require(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY|TOKEN_DUPLICATE|TOKEN_ASSIGN_PRIMARY,&raw)!=0,"open own token");
    Handle original(raw);
    DWORD length=0;GetTokenInformation(original.h,TokenUser,nullptr,0,&length);
    require(length>0&&length<=65536,"token user size");
    std::vector<BYTE> buf(length);
    require(GetTokenInformation(original.h,TokenUser,buf.data(),length,&length)!=0,"read own token user");
    const auto* user=reinterpret_cast<const TOKEN_USER*>(buf.data());
    LPWSTR sidString=nullptr;
    require(ConvertSidToStringSidW(user->User.Sid,&sidString)!=0,"format own SID");
    Local sidMemory{sidString};
    const std::wstring userSid(sidString);
    BYTE restrictedSid[SECURITY_MAX_SID_SIZE]{};
    DWORD sidSize=sizeof(restrictedSid);
    require(CreateWellKnownSid(WinRestrictedCodeSid,nullptr,restrictedSid,&sidSize)!=0,"create restricting SID");
    SID_AND_ATTRIBUTES restricting{restrictedSid,0};
    HANDLE restrictedRaw=nullptr;
    require(CreateRestrictedToken(original.h,DISABLE_MAX_PRIVILEGE,0,nullptr,0,nullptr,1,&restricting,&restrictedRaw)!=0,"create restricted token");
    Handle restricted(restrictedRaw);
    require(IsTokenRestricted(restricted.h)!=0,"restricted token readback");
    wchar_t temp[32768]{};
    const DWORD n=GetTempPathW(32768,temp);
    require(n>0&&n<32768,"get fixture temp root");
    GUID id{};require(SUCCEEDED(CoCreateGuid(&id)),"unique fixture ID");
    wchar_t name[64]{};require(StringFromGUID2(id,name,64)>0,"format fixture ID");
    Fixture f;
    f.dir=std::wstring(temp)+L"saban-fixture-"+name;
    f.shared=f.dir+L"\\shared.txt";
    f.protectedFile=f.dir+L"\\protected.txt";
    const std::wstring base=L"D:P(A;;FA;;;"+userSid+L")";
    PSECURITY_DESCRIPTOR dirSd=nullptr;
    const std::wstring dirAcl=base+L"(A;;FRFX;;;RC)";
    require(ConvertStringSecurityDescriptorToSecurityDescriptorW(dirAcl.c_str(),SDDL_REVISION_1,&dirSd,nullptr)!=0,"fixture directory ACL");
    Local dirMemory{dirSd};
    SECURITY_ATTRIBUTES dirSa{sizeof(dirSa),dirSd,FALSE};
    require(CreateDirectoryW(f.dir.c_str(),&dirSa)!=0,"create new fixture directory");f.dirMade=true;
    makeFixture(f.shared,base+L"(A;;FRFW;;;RC)",f.sharedMade);
    makeFixture(f.protectedFile,base,f.protectedMade);
    // Both objects must exist and be accessible under the positive control.
    for(const auto& file:{f.shared,f.protectedFile}){
      require(probe(file,FILE_READ_DATA).opened&&probe(file,FILE_WRITE_DATA).opened,"unrestricted positive control");
    }
    Impersonation scope;
    require(ImpersonateLoggedOnUser(restricted.h)!=0,"enter restricted thread context");scope.active=true;
    HANDLE threadRaw=nullptr;
    require(OpenThreadToken(GetCurrentThread(),TOKEN_QUERY,TRUE,&threadRaw)!=0,"read effective thread token");
    Handle effective(threadRaw);
    require(IsTokenRestricted(effective.h)!=0,"effective token is restricted");
    require(probe(f.shared,FILE_READ_DATA).opened&&probe(f.shared,FILE_WRITE_DATA).opened,"shared positive control under restriction");
    const auto deniedRead=probe(f.protectedFile,FILE_READ_DATA);
    const auto deniedWrite=probe(f.protectedFile,FILE_WRITE_DATA);
    require(!deniedRead.opened&&deniedRead.error==ERROR_ACCESS_DENIED,"protected read not explicitly denied");
    require(!deniedWrite.opened&&deniedWrite.error==ERROR_ACCESS_DENIED,"protected write not explicitly denied");
    scope.finish();
    require(probe(f.protectedFile,FILE_READ_DATA).opened&&probe(f.protectedFile,FILE_WRITE_DATA).opened,"post-revert positive control");
    std::cout<<R"({"schema":"evercraft.saban.windows-restricted-thread-observation.v1","synthetic_only":true,"shared_fixture_read_write_access":true,"protected_fixture_read_denied":true,"protected_fixture_write_denied":true,"post_revert_positive_control":true,"primary_process_isolation_proven":false,"execution_authorized":false})"<<std::endl;
    proveRestrictedProcess(f,restricted.h,base);
    f.clean();
    std::cout<<R"({"schema":"evercraft.saban.windows-restricted-file-canary.v1","synthetic_only":true,"effective_restricted_token_observed":true,"unrestricted_positive_control":true,"shared_fixture_read_write_access":true,"protected_fixture_read_denied":true,"protected_fixture_write_denied":true,"post_revert_positive_control":true,"fixture_cleanup_confirmed":true,"matched_unrestricted_process_control_passed":true,"private_noninteractive_desktop_fixture_used":true,"private_desktop_handles_closed":true,"fixed_restricted_primary_child_access_checks_passed":true,"primary_restriction_survives_revert":true,"restricted_child_job_empty":true,"arbitrary_workload_isolated":false,"protected_data_isolation_proven":false,"network_isolation_proven":false,"partner_host_attested":false,"execution_authorized":false})"<<std::endl;
    return 0;
  }catch(const std::exception& e){std::cerr<<"FILE_CANARY_HOLD: "<<e.what()<<std::endl;return 1;}
}
