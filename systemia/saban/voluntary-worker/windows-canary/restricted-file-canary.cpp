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
// Fixed child checks only these two synthetic names in its dedicated cwd.
// No path, workload, credentials, network or executable supplied by a caller.
static int primaryChild(){
  HANDLE raw=nullptr;
  if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&raw))return 92;
  Handle token(raw);
  TOKEN_TYPE type{};DWORD count=0;
  if(!GetTokenInformation(token.h,TokenType,&type,sizeof(type),&count)||
     type!=TokenPrimary||!IsTokenRestricted(token.h))return 93;
  // Reverting thread impersonation must not restore the parent's primary token.
  if(!RevertToSelf())return 94;
  if(!probe(L"shared.txt",FILE_READ_DATA).opened||
     !probe(L"shared.txt",FILE_WRITE_DATA).opened)return 95;
  const auto r=probe(L"protected.txt",FILE_READ_DATA);
  const auto w=probe(L"protected.txt",FILE_WRITE_DATA);
  return !r.opened&&r.error==ERROR_ACCESS_DENIED&&!w.opened&&w.error==ERROR_ACCESS_DENIED?0:96;
}
static void proveRestrictedProcess(Fixture& f,HANDLE restricted,const std::wstring& base){
  wchar_t self[32768]{};
  const DWORD n=GetModuleFileNameW(nullptr,self,32768);
  require(n>0&&n<32768,"own executable path");
  f.executable=f.dir+L"\\fixture-child.exe";
  require(CopyFileW(self,f.executable.c_str(),TRUE)!=0,"create disposable executable copy");
  f.exeMade=true;
  PSECURITY_DESCRIPTOR sd=nullptr;
  const std::wstring executableAcl=base+L"(A;;FRFX;;;RC)";
  require(ConvertStringSecurityDescriptorToSecurityDescriptorW(executableAcl.c_str(),SDDL_REVISION_1,&sd,nullptr)!=0,"disposable executable ACL");
  Local memory{sd};
  require(SetFileSecurityW(f.executable.c_str(),DACL_SECURITY_INFORMATION|PROTECTED_DACL_SECURITY_INFORMATION,sd)!=0,"set ACL on disposable copy only");
  Handle job(CreateJobObjectW(nullptr,nullptr));
  require(job.h!=nullptr,"create restricted child job");
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  limits.BasicLimitInformation.ActiveProcessLimit=1;
  limits.JobMemoryLimit=256ull*1024*1024;
  require(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&limits,sizeof(limits))!=0,"set restricted child job limits");
  std::wstring cmd=L"\""+f.executable+L"\" --synthetic-primary-child";
  STARTUPINFOW si{};si.cb=sizeof(si);
  PROCESS_INFORMATION pi{};
  // No inherited handles or parent environment (empty Unicode environment block).
  wchar_t environment[2]={0,0};
  require(CreateProcessAsUserW(restricted,f.executable.c_str(),cmd.data(),nullptr,nullptr,FALSE,
    CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT,environment,f.dir.c_str(),&si,&pi)!=0,
    "create restricted primary process");
  Handle process(pi.hProcess),thread(pi.hThread);
  try{
    require(AssignProcessToJobObject(job.h,process.h)!=0,"assign restricted primary child");
    BOOL member=FALSE;
    require(IsProcessInJob(process.h,job.h,&member)!=0&&member,"verify restricted child membership");
    HANDLE raw=nullptr;
    require(OpenProcessToken(process.h,TOKEN_QUERY,&raw)!=0,"supervisor read child primary token");
    Handle primary(raw);
    TOKEN_TYPE type{};DWORD count=0;
    require(GetTokenInformation(primary.h,TokenType,&type,sizeof(type),&count)!=0&&
      type==TokenPrimary&&IsTokenRestricted(primary.h),"supervisor restricted primary readback");
    require(ResumeThread(thread.h)!=static_cast<DWORD>(-1),"resume restricted primary child");
    require(WaitForSingleObject(process.h,5000)==WAIT_OBJECT_0,"restricted child timeout");
    DWORD exitCode=0;
    require(GetExitCodeProcess(process.h,&exitCode)!=0,"read restricted child outcome");
    if(exitCode!=0)throw std::runtime_error("restricted primary child access check exit "+std::to_string(exitCode));
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION accounting{};
    bool empty=false;
    for(int i=0;i<50;++i){
      require(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&accounting,sizeof(accounting),nullptr)!=0,"restricted job cleanup accounting");
      if(accounting.ActiveProcesses==0){empty=true;break;}
      Sleep(20);
    }
    require(empty,"restricted job remains populated");
  }catch(...){
    if(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT){
      TerminateProcess(process.h,78);WaitForSingleObject(process.h,5000);
    }
    throw;
  }
}
int wmain(int argc,wchar_t** argv){
  if(argc==2&&std::wstring(argv[1])==L"--synthetic-primary-child")return primaryChild();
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
    proveRestrictedProcess(f,restricted.h,base);
    f.clean();
    std::cout<<R"({"schema":"evercraft.saban.windows-restricted-file-canary.v1","synthetic_only":true,"effective_restricted_token_observed":true,"unrestricted_positive_control":true,"shared_fixture_read_write_access":true,"protected_fixture_read_denied":true,"protected_fixture_write_denied":true,"post_revert_positive_control":true,"fixture_cleanup_confirmed":true,"fixed_restricted_primary_child_access_checks_passed":true,"primary_restriction_survives_revert":true,"restricted_child_job_empty":true,"arbitrary_workload_isolated":false,"protected_data_isolation_proven":false,"network_isolation_proven":false,"partner_host_attested":false,"execution_authorized":false})"<<std::endl;
    return 0;
  }catch(const std::exception& e){std::cerr<<"FILE_CANARY_HOLD: "<<e.what()<<std::endl;return 1;}
}
