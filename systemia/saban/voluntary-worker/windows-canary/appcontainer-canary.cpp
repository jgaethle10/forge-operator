// Hosted Windows CI only. Unique disposable profile, fixed synthetic files.
// No external commands, real records, external network traffic, or existing ACL changes.
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <windows.h>
#include <userenv.h>
#include <sddl.h>
#include <objbase.h>
#include <iostream>
#include <string>
#include <vector>
#include <stdexcept>
#include <exception>
#include <cstddef>
struct Handle{
  HANDLE h;
  explicit Handle(HANDLE v):h(v){}
  Handle(const Handle&)=delete;
  ~Handle(){if(h&&h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
};
struct Local{HLOCAL p;~Local(){if(p)LocalFree(p);}};
static void check(bool pass,const char* message){
  if(!pass)throw std::runtime_error(std::string(message)+": "+std::to_string(GetLastError()));
}
struct Profile{
  std::wstring name;PSID sid=nullptr;bool created=false;
  ~Profile(){if(created)DeleteAppContainerProfile(name.c_str());if(sid)FreeSid(sid);}
  void create(){
    const HRESULT hr=CreateAppContainerProfile(name.c_str(),L"Saban CI fixture",L"Disposable synthetic containment canary",nullptr,0,&sid);
    if(FAILED(hr))throw std::runtime_error("create unique AppContainer profile HRESULT "+std::to_string(static_cast<unsigned long>(hr)));
    created=true;check(sid!=nullptr&&IsValidSid(sid),"profile SID");
  }
  void clean(){
    const HRESULT hr=DeleteAppContainerProfile(name.c_str());
    if(FAILED(hr))throw std::runtime_error("remove AppContainer profile HRESULT "+std::to_string(static_cast<unsigned long>(hr)));
    created=false;
  }
};
struct Fixture{
  std::wstring dir,exe,shared,protectedFile,extra;
  bool madeDir=false,madeExe=false,madeShared=false,madeProtected=false;
  ~Fixture(){if(madeDir&&!extra.empty())DeleteFileW(extra.c_str());if(madeExe)DeleteFileW(exe.c_str());if(madeShared)DeleteFileW(shared.c_str());if(madeProtected)DeleteFileW(protectedFile.c_str());if(madeDir)RemoveDirectoryW(dir.c_str());}
  void clean(){
    if(GetFileAttributesW(extra.c_str())!=INVALID_FILE_ATTRIBUTES)
      check(DeleteFileW(extra.c_str())!=0,"remove unexpected synthetic creation");
    else check(GetLastError()==ERROR_FILE_NOT_FOUND,"verify extra fixture absent");
    check(DeleteFileW(exe.c_str())!=0,"remove fixture image");madeExe=false;
    check(DeleteFileW(shared.c_str())!=0,"remove shared fixture");madeShared=false;
    check(DeleteFileW(protectedFile.c_str())!=0,"remove protected fixture");madeProtected=false;
    check(RemoveDirectoryW(dir.c_str())!=0,"remove fixture directory");madeDir=false;
  }
};
static std::wstring sidText(PSID sid){
  LPWSTR raw=nullptr;check(ConvertSidToStringSidW(sid,&raw)!=0,"format SID");
  Local mem{raw};return raw;
}
static PSECURITY_DESCRIPTOR descriptor(const std::wstring& value){
  PSECURITY_DESCRIPTOR sd=nullptr;
  check(ConvertStringSecurityDescriptorToSecurityDescriptorW(value.c_str(),SDDL_REVISION_1,&sd,nullptr)!=0,"fixture security descriptor");
  return sd;
}
static void makeFile(const std::wstring& path,const std::wstring& acl,bool& made){
  auto sd=descriptor(acl);Local mem{sd};SECURITY_ATTRIBUTES sa{sizeof(sa),sd,FALSE};
  Handle file(CreateFileW(path.c_str(),GENERIC_WRITE,0,&sa,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr));
  check(file.h!=INVALID_HANDLE_VALUE,"create new fixture");made=true;
  DWORD n=0;const char marker='S';
  check(WriteFile(file.h,&marker,1,&n,nullptr)!=0&&n==1,"write synthetic marker");
}
static bool readMarker(const wchar_t* path,char expected){
  Handle file(CreateFileW(path,FILE_READ_DATA,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
  if(file.h==INVALID_HANDLE_VALUE)return false;
  char actual=0;DWORD n=0;
  return ReadFile(file.h,&actual,1,&n,nullptr)&&n==1&&actual==expected;
}
static bool writeMarker(const wchar_t* path,char marker='T'){
  Handle file(CreateFileW(path,FILE_WRITE_DATA,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
  if(file.h==INVALID_HANDLE_VALUE)return false;
  DWORD n=0;return WriteFile(file.h,&marker,1,&n,nullptr)&&n==1;
}
static bool denied(const wchar_t* path,DWORD access){
  Handle file(CreateFileW(path,access,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
  return file.h==INVALID_HANDLE_VALUE&&GetLastError()==ERROR_ACCESS_DENIED;
}
// Only the new fixture directory is tested. No existing host files are
// enumerated, created, deleted, or modified by this storage-access probe.
static bool absent(const wchar_t* path){
  return GetFileAttributesW(path)==INVALID_FILE_ATTRIBUTES&&GetLastError()==ERROR_FILE_NOT_FOUND;
}
static bool createDenied(){
  Handle file(CreateFileW(L"unapproved.txt",FILE_WRITE_DATA,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr));
  return file.h==INVALID_HANDLE_VALUE&&GetLastError()==ERROR_ACCESS_DENIED;
}
static void storagePositiveControl(const Fixture& f){
  check(absent(f.extra.c_str()),"unexpected preexisting storage fixture");
  {
    Handle file(CreateFileW(f.extra.c_str(),FILE_WRITE_DATA,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr));
    check(file.h!=INVALID_HANDLE_VALUE,"supervisor create positive control");
  }
  check(DeleteFileW(f.extra.c_str())!=0&&absent(f.extra.c_str()),"supervisor delete positive control");
  Handle shared(CreateFileW(f.shared.c_str(),DELETE,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
  check(shared.h!=INVALID_HANDLE_VALUE,"supervisor shared DELETE access positive control");
}
static bool containerToken(HANDLE token,PSID expected=nullptr){
  DWORD isContainer=0,n=0;
  if(!GetTokenInformation(token,TokenIsAppContainer,&isContainer,sizeof(isContainer),&n)||!isContainer)return false;
  GetTokenInformation(token,TokenAppContainerSid,nullptr,0,&n);
  if(n==0||n>65536)return false;
  std::vector<BYTE> buf(n);
  if(!GetTokenInformation(token,TokenAppContainerSid,buf.data(),n,&n))return false;
  auto sid=reinterpret_cast<TOKEN_APPCONTAINER_INFORMATION*>(buf.data())->TokenAppContainer;
  if(!sid||!IsValidSid(sid)||(expected&&!EqualSid(sid,expected)))return false;
  n=0;GetTokenInformation(token,TokenCapabilities,nullptr,0,&n);
  if(n==0||n>65536)return false;
  std::vector<BYTE> caps(n);
  return GetTokenInformation(token,TokenCapabilities,caps.data(),n,&n)&&
    reinterpret_cast<TOKEN_GROUPS*>(caps.data())->GroupCount==0;
}
// All addresses are fixed to 127.0.0.1; no DNS, external destination,
// firewall changes, exemptions, or traffic to existing services.
struct Winsock{
  bool initialized=false;
  Winsock(){WSADATA data{};initialized=WSAStartup(MAKEWORD(2,2),&data)==0;}
  ~Winsock(){if(initialized)WSACleanup();}
};
struct Socket{
  SOCKET s;
  explicit Socket(SOCKET value):s(value){}
  Socket(const Socket&)=delete;
  ~Socket(){if(s!=INVALID_SOCKET)closesocket(s);}
};
static sockaddr_in loopback(unsigned short port){
  sockaddr_in addr{};addr.sin_family=AF_INET;addr.sin_addr.s_addr=htonl(INADDR_LOOPBACK);addr.sin_port=htons(port);
  return addr;
}
static bool readable(SOCKET s,long milliseconds){
  fd_set set;FD_ZERO(&set);FD_SET(s,&set);
  timeval timeout{milliseconds/1000,(milliseconds%1000)*1000};
  const int result=select(0,&set,nullptr,nullptr,&timeout);
  check(result!=SOCKET_ERROR,"loopback listener select");
  return result>0;
}
struct Listener{
  Winsock stack;
  Socket socket{INVALID_SOCKET};
  unsigned short port=0;
  Listener(){
    check(stack.initialized,"supervisor Winsock startup");
    socket.s=::socket(AF_INET,SOCK_STREAM,IPPROTO_TCP);
    check(socket.s!=INVALID_SOCKET,"create disposable listener");
    BOOL exclusive=TRUE;
    check(setsockopt(socket.s,SOL_SOCKET,SO_EXCLUSIVEADDRUSE,reinterpret_cast<const char*>(&exclusive),sizeof(exclusive))==0,"exclusive loopback listener");
    auto addr=loopback(0);
    check(bind(socket.s,reinterpret_cast<const sockaddr*>(&addr),sizeof(addr))==0,"bind fixed loopback");
    check(listen(socket.s,2)==0,"listen synthetic endpoint");
    int length=sizeof(addr);
    check(getsockname(socket.s,reinterpret_cast<sockaddr*>(&addr),&length)==0&&addr.sin_addr.s_addr==htonl(INADDR_LOOPBACK),"verify loopback binding");
    port=ntohs(addr.sin_port);check(port!=0,"ephemeral port");
  }
  void positive(){
    Socket client(::socket(AF_INET,SOCK_STREAM,IPPROTO_TCP));
    check(client.s!=INVALID_SOCKET,"positive-control socket");
    const auto addr=loopback(port);
    check(connect(client.s,reinterpret_cast<const sockaddr*>(&addr),sizeof(addr))==0,"supervisor loopback connection");
    check(readable(socket.s,1000),"supervisor connection arrived");
    Socket peer(accept(socket.s,nullptr,nullptr));check(peer.s!=INVALID_SOCKET,"accept supervisor control");
    check(!readable(socket.s,0),"unexpected additional connection");
  }
};
static unsigned short parsePort(const wchar_t* value){
  unsigned port=0;unsigned digits=0;
  for(;*value;++value){
    if(*value<L'0'||*value>L'9'||++digits>5)return 0;
    port=port*10+static_cast<unsigned>(*value-L'0');
    if(port>65535)return 0;
  }
  return static_cast<unsigned short>(port);
}
// A timeout is an observation, never a policy denial. Encode the failing
// stage and exact Winsock error in the child exit status; no output handle
// inheritance or external communication is needed.
// Read-only policy observation for the exact synthetic package SID.
// Do not log the exemption list, change policy, or inspect other profiles.
static void observeLoopbackExemption(PSID package,bool after){
  HMODULE dll=LoadLibraryExW(L"FirewallAPI.dll",nullptr,LOAD_LIBRARY_SEARCH_SYSTEM32);
  check(dll!=nullptr,"load system firewall query API");
  struct Module{HMODULE h;~Module(){FreeLibrary(h);}} module{dll};
  using Query=DWORD(WINAPI*)(DWORD*,PSID_AND_ATTRIBUTES*);
  const auto query=reinterpret_cast<Query>(GetProcAddress(dll,"NetworkIsolationGetAppContainerConfig"));
  check(query!=nullptr,"resolve read-only loopback configuration query");
  struct Result{
    DWORD count=0;PSID_AND_ATTRIBUTES entries=nullptr;
    ~Result(){
      if(entries){
        for(DWORD i=0;i<count;++i)if(entries[i].Sid)HeapFree(GetProcessHeap(),0,entries[i].Sid);
        HeapFree(GetProcessHeap(),0,entries);
      }
    }
  } result;
  const DWORD status=query(&result.count,&result.entries);
  if(status!=ERROR_SUCCESS)throw std::runtime_error("loopback exemption readback error "+std::to_string(status));
  check(result.count==0||result.entries!=nullptr,"invalid exemption response");
  bool exempt=false;
  for(DWORD i=0;i<result.count;++i){
    check(result.entries[i].Sid&&IsValidSid(result.entries[i].Sid),"invalid exemption SID");
    if(EqualSid(result.entries[i].Sid,package))exempt=true;
  }
  std::cout<<"{\"schema\":\"evercraft.saban.windows-loopback-exemption-observation.v1\",\"phase\":\""
    <<(after?"after":"before")<<"\",\"exact_fixture_sid_exempt\":"<<(exempt?"true":"false")
    <<",\"read_only\":true,\"network_isolation_proven\":false,\"execution_authorized\":false}"<<std::endl;
  check(!exempt,"fixture has unexpected loopback exemption");
}
static int networkOutcome(unsigned short port){
  Winsock stack;if(!stack.initialized)return 110;
  Socket socket(::socket(AF_INET,SOCK_STREAM,IPPROTO_TCP));
  if(socket.s==INVALID_SOCKET)return 0x10000+WSAGetLastError();
  u_long nonblocking=1;
  if(ioctlsocket(socket.s,FIONBIO,&nonblocking)==SOCKET_ERROR)return 0x20000+WSAGetLastError();
  const auto addr=loopback(port);
  if(connect(socket.s,reinterpret_cast<const sockaddr*>(&addr),sizeof(addr))==0)return 111;
  const int initial=WSAGetLastError();
  if(initial==WSAEACCES)return 0;
  if(initial!=WSAEWOULDBLOCK)return 0x30000+initial;
  fd_set writable,failed;FD_ZERO(&writable);FD_ZERO(&failed);
  FD_SET(socket.s,&writable);FD_SET(socket.s,&failed);
  timeval timeout{1,500000};
  const int ready=select(0,nullptr,&writable,&failed,&timeout);
  if(ready==0)return 112;
  if(ready==SOCKET_ERROR)return 0x40000+WSAGetLastError();
  int error=0,length=sizeof(error);
  if(getsockopt(socket.s,SOL_SOCKET,SO_ERROR,reinterpret_cast<char*>(&error),&length)==SOCKET_ERROR)
    return 0x50000+WSAGetLastError();
  if(error==WSAEACCES&&FD_ISSET(socket.s,&failed))return 0;
  if(error==0&&FD_ISSET(socket.s,&writable)&&!FD_ISSET(socket.s,&failed))return 111;
  return 0x60000+error;
}
static int child(unsigned short port){
  HANDLE raw=nullptr;if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&raw))return 90;
  Handle token(raw);
  if(!containerToken(token.h))return 91;
  if(!readMarker(L"shared.txt",'S')||!writeMarker(L"shared.txt"))return 92;
  if(!denied(L"protected.txt",FILE_READ_DATA)||!denied(L"protected.txt",FILE_WRITE_DATA))return 93;
  if(!createDenied())return 96;
  if(!denied(L"shared.txt",DELETE))return 97;
  return networkOutcome(port);
}
struct Attributes{
  LPPROC_THREAD_ATTRIBUTE_LIST list=nullptr;
  std::vector<BYTE> bytes;
  ~Attributes(){if(list)DeleteProcThreadAttributeList(list);}
  void init(SECURITY_CAPABILITIES& caps,HANDLE* jobList=nullptr){
    const DWORD count=jobList?2:1;
    SIZE_T size=0;InitializeProcThreadAttributeList(nullptr,count,0,&size);
    check(size>0&&size<=65536,"attribute list size");
    bytes.resize(size);
    auto p=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(bytes.data());
    check(InitializeProcThreadAttributeList(p,count,0,&size)!=0,"initialize attributes");list=p;
    check(UpdateProcThreadAttribute(list,0,PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,&caps,sizeof(caps),nullptr,nullptr)!=0,"set AppContainer identity");
    if(jobList)check(UpdateProcThreadAttribute(list,0,PROC_THREAD_ATTRIBUTE_JOB_LIST,jobList,sizeof(HANDLE),nullptr,nullptr)!=0,"set creation-time job membership");
  }
};
// Fixed synthetic worker; its ready marker proves it reached user code.
// It deliberately does not cooperate with shutdown. No networking, lease
// refresh, external input, or real workload is used by this stop fixture.
static int stopChild(){
  HANDLE raw=nullptr;if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&raw))return 120;
  Handle token(raw);
  if(!containerToken(token.h)||!readMarker(L"shared.txt",'T')||
     !writeMarker(L"shared.txt",'R'))return 121;
  Sleep(30000);
  return 122; // natural completion must not be observed as a forced stop
}
// Bounded readback of this newly created job only. Do not open, inspect,
// log identifiers for, or terminate any process by PID. Membership readback
// is diagnostic, not a substitute for the independent accounting gate.
static bool observeStopMembers(HANDLE job,DWORD expected,const char* phase){
  constexpr size_t capacity=16;
  constexpr size_t bytes=offsetof(JOBOBJECT_BASIC_PROCESS_ID_LIST,ProcessIdList)+capacity*sizeof(ULONG_PTR);
  alignas(JOBOBJECT_BASIC_PROCESS_ID_LIST) BYTE buffer[bytes]{};
  auto* list=reinterpret_cast<JOBOBJECT_BASIC_PROCESS_ID_LIST*>(buffer);
  DWORD returned=0;
  const BOOL ok=QueryInformationJobObject(job,JobObjectBasicProcessIdList,list,static_cast<DWORD>(bytes),&returned);
  const DWORD error=ok?ERROR_SUCCESS:GetLastError();
  const bool complete=ok&&list->NumberOfProcessIdsInList<=capacity&&
    list->NumberOfAssignedProcesses==list->NumberOfProcessIdsInList;
  unsigned matches=0,others=0;
  if(complete){
    for(DWORD i=0;i<list->NumberOfProcessIdsInList;++i){
      if(list->ProcessIdList[i]==static_cast<ULONG_PTR>(expected))++matches;
      else ++others;
    }
  }
  std::cout<<"{\"schema\":\"evercraft.saban.windows-appcontainer-job-membership-diagnostic.v1\",\"phase\":\""<<phase
    <<"\",\"query_succeeded\":"<<(ok?"true":"false")<<",\"complete_list\":"<<(complete?"true":"false")
    <<",\"win32_error\":"<<error<<",\"reported_bytes\":"<<returned
    <<",\"assigned_count\":"<<list->NumberOfAssignedProcesses<<",\"listed_count\":"<<list->NumberOfProcessIdsInList
    <<",\"expected_id_matches\":"<<(complete?std::to_string(matches):"null")
    <<",\"other_entries\":"<<(complete?std::to_string(others):"null")
    <<",\"raw_identifiers_logged\":false,\"execution_authorized\":false}"<<std::endl;
  return complete&&list->NumberOfAssignedProcesses==1&&matches==1&&others==0;
}
static void proveCloseStop(const Fixture& f,PSID package,std::wstring& env){
  Handle job(CreateJobObjectW(nullptr,nullptr));
  check(job.h!=nullptr,"create distinct unnamed stop job");
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|
    JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  limits.BasicLimitInformation.ActiveProcessLimit=1;
  limits.JobMemoryLimit=256ull*1024*1024;
  check(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&limits,sizeof(limits))!=0,"set stop job limits");
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION actual{};
  check(QueryInformationJobObject(job.h,JobObjectExtendedLimitInformation,&actual,sizeof(actual),nullptr)!=0&&
    actual.BasicLimitInformation.LimitFlags==limits.BasicLimitInformation.LimitFlags&&
    actual.BasicLimitInformation.ActiveProcessLimit==1&&actual.JobMemoryLimit==limits.JobMemoryLimit,"stop job limit readback");
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION initial{};
  check(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&initial,sizeof(initial),nullptr)!=0&&
    initial.ActiveProcesses==0&&initial.TotalProcesses==0,"new stop job initially empty");
  DWORD handleFlags=0;
  check(GetHandleInformation(job.h,&handleFlags)!=0&&(handleFlags&HANDLE_FLAG_INHERIT)==0,"stop job handle not inheritable");
  std::wstring cmd=L"\""+f.exe+L"\" --synthetic-appcontainer-stop-child";
  PROCESS_INFORMATION pi{};
  {
    // Request both AppContainer identity and job membership at creation.
    // The attribute value and security capabilities remain live through
    // CreateProcessW. Dispose of the list before closing the job handle.
    SECURITY_CAPABILITIES stopCaps{};stopCaps.AppContainerSid=package;
    HANDLE jobs[]={job.h};
    Attributes stopAttributes;stopAttributes.init(stopCaps,jobs);
    STARTUPINFOEXW stopSi{};stopSi.StartupInfo.cb=sizeof(stopSi);stopSi.lpAttributeList=stopAttributes.list;
    // Compare the pinned CREATE_NO_WINDOW baseline (run 51174391969)
    // with DETACHED_PROCESS, without changing job membership, token,
    // process cap, memory cap, handle inheritance or the child workload.
    // Microsoft console creation flags distinguish hidden-console creation
    // from detachment. No inference about the unexpected member's identity.
    std::cout<<R"({"schema":"evercraft.saban.windows-appcontainer-console-mode-observation.v1","synthetic_only":true,"launch_mode":"DETACHED_PROCESS","baseline_run":"51174391969","active_process_limit":1,"job_memory_limit_bytes":268435456,"capabilities_requested":0,"inherited_handles":false,"execution_authorized":false})"<<std::endl;
    check(CreateProcessW(f.exe.c_str(),cmd.data(),nullptr,nullptr,FALSE,EXTENDED_STARTUPINFO_PRESENT|
      CREATE_SUSPENDED|DETACHED_PROCESS|CREATE_UNICODE_ENVIRONMENT,env.data(),f.dir.c_str(),&stopSi.StartupInfo,&pi)!=0,"create suspended detached stop fixture in job");
  }
  Handle process(pi.hProcess),thread(pi.hThread);
  try{
    BOOL member=FALSE;check(IsProcessInJob(process.h,job.h,&member)!=0&&member,"creation-time stop fixture membership");
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION suspended{};
    check(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&suspended,sizeof(suspended),nullptr)!=0,"suspended stop accounting");
    std::cout<<"{\"schema\":\"evercraft.saban.windows-appcontainer-creation-job-observation.v1\",\"initial_active_processes\":0,\"suspended_active_processes\":"<<suspended.ActiveProcesses
      <<",\"suspended_total_processes\":"<<suspended.TotalProcesses
      <<",\"creation_time_membership_verified\":true,\"execution_authorized\":false}"<<std::endl;
    check(observeStopMembers(job.h,pi.dwProcessId,"suspended"),"exact suspended stop membership list");
    check(suspended.ActiveProcesses==1&&suspended.TotalProcesses==1,"unexpected creation-time stop membership count");
    HANDLE raw=nullptr;check(OpenProcessToken(process.h,TOKEN_QUERY,&raw)!=0,"read stop fixture token");
    {Handle token(raw);check(containerToken(token.h,package),"stop fixture exact package and zero capabilities");}
    check(ResumeThread(thread.h)!=static_cast<DWORD>(-1),"resume stop fixture");
    bool ready=false;
    for(int i=0;i<150;++i){
      check(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT,"stop fixture exited before ready");
      if(readMarker(f.shared.c_str(),'R')){ready=true;break;}Sleep(20);
    }
    check(ready&&WaitForSingleObject(process.h,0)==WAIT_TIMEOUT,"ready live stop fixture");
    observeStopMembers(job.h,pi.dwProcessId,"ready");
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION before{};
    bool accounted=false;
    for(int i=0;i<100;++i){
      BOOL stillMember=FALSE;
      check(IsProcessInJob(process.h,job.h,&stillMember)!=0&&stillMember,"live stop membership");
      check(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT,"stop fixture exited during accounting");
      check(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&before,sizeof(before),nullptr)!=0,"query live stop accounting");
      if(i==0||i==99||before.ActiveProcesses==1)
        std::cout<<"{\"schema\":\"evercraft.saban.windows-appcontainer-stop-accounting.v1\",\"attempt\":"<<i+1
          <<",\"active_processes\":"<<before.ActiveProcesses<<",\"total_processes\":"<<before.TotalProcesses
          <<",\"terminated_processes\":"<<before.TotalTerminatedProcesses
          <<",\"exact_process_member\":true,\"exact_process_running\":true,\"execution_authorized\":false}"<<std::endl;
      if(before.ActiveProcesses==1&&before.TotalProcesses==1){accounted=true;break;}
      Sleep(20);
    }
    const bool exactLiveList=observeStopMembers(job.h,pi.dwProcessId,"pre_close_gate");
    if(!accounted||!exactLiveList){
      observeStopMembers(job.h,pi.dwProcessId,"accounting_hold");
      // Distinguish explicit owned-job termination from last-handle closure.
      // Keep the job handle for bounded kernel accounting after termination.
      // Never open or terminate a process by the unexpected member's PID.
      const BOOL requested=TerminateJobObject(job.h,79);
      const DWORD terminateError=requested?ERROR_SUCCESS:GetLastError();
      const DWORD wait=requested?WaitForSingleObject(process.h,5000):WAIT_TIMEOUT;
      DWORD childCode=0;
      const bool exactExit=wait==WAIT_OBJECT_0&&GetExitCodeProcess(process.h,&childCode)!=0&&childCode==79;
      JOBOBJECT_BASIC_ACCOUNTING_INFORMATION after{};
      bool readback=false,empty=false;
      for(int i=0;requested&&i<100;++i){
        readback=QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&after,sizeof(after),nullptr)!=0;
        if(!readback)break;
        if(after.ActiveProcesses==0){empty=true;break;}
        Sleep(20);
      }
      observeStopMembers(job.h,pi.dwProcessId,"after_explicit_termination");
      std::cout<<"{\"schema\":\"evercraft.saban.windows-appcontainer-hold-job-termination-observation.v1\",\"synthetic_only\":true,\"accounting_gate_passed\":false,\"owned_job_termination_requested\":"<<(requested?"true":"false")
        <<",\"termination_win32_error\":"<<terminateError<<",\"known_child_exit_matched\":"<<(exactExit?"true":"false")
        <<",\"post_stop_accounting_available\":"<<(readback?"true":"false")
        <<",\"post_stop_active_processes\":"<<(readback?std::to_string(after.ActiveProcesses):"null")
        <<",\"post_stop_total_processes\":"<<(readback?std::to_string(after.TotalProcesses):"null")
        <<",\"kernel_job_empty_observed\":"<<(empty?"true":"false")
        <<",\"unknown_member_identity_verified\":false,\"shutdown_verified\":false,\"execution_authorized\":false}"<<std::endl;
      // Always close only the job created above, retaining kill-on-close as
      // fallback. The original failed process-count gate remains a HOLD.
      check(CloseHandle(job.h)!=0,"close discrepant synthetic job");job.h=nullptr;
      const DWORD cleanupWait=WaitForSingleObject(process.h,5000);
      std::cout<<"{\"schema\":\"evercraft.saban.windows-appcontainer-hold-cleanup-observation.v1\",\"accounting_gate_passed\":false,\"owned_job_handle_closed\":true,\"known_child_signaled\":"<<(cleanupWait==WAIT_OBJECT_0?"true":"false")
        <<",\"wait_status\":"<<cleanupWait<<",\"shutdown_verified\":false,\"execution_authorized\":false}"<<std::endl;
      throw std::runtime_error("live stop accounting did not converge");
    }
    check(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT,"stop fixture exited before close");
    const ULONGLONG start=GetTickCount64();
    // No explicit TerminateJobObject/TerminateProcess on the success path.
    check(CloseHandle(job.h)!=0,"close final owned job handle");job.h=nullptr;
    check(WaitForSingleObject(process.h,5000)==WAIT_OBJECT_0,"kill-on-close exact process exit");
    DWORD code=0;check(GetExitCodeProcess(process.h,&code)!=0&&code!=STILL_ACTIVE&&code!=122,"forced exit observed");
    const auto elapsed=GetTickCount64()-start;
    std::cout<<"{\"schema\":\"evercraft.saban.windows-appcontainer-close-stop-observation.v1\",\"synthetic_only\":true,\"exact_package_verified\":true,\"ready_marker_observed\":true,\"pre_stop_active_processes\":1,\"pre_close_exact_membership_list_verified\":true,\"creation_time_membership_verified\":true,\"kill_on_close_readback\":true,\"last_owned_job_handle_closed\":true,\"exact_process_handle_signaled\":true,\"elapsed_ms\":"<<elapsed
      <<",\"exit_code\":"<<code<<",\"network_dependency\":false,\"physical_offline_stop_proven\":false,\"execution_authorized\":false}"<<std::endl;
  }catch(...){
    if(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT){TerminateProcess(process.h,78);WaitForSingleObject(process.h,5000);}
    throw;
  }
}
int wmain(int argc,wchar_t** argv){
  if(argc==2&&lstrcmpW(argv[1],L"--synthetic-appcontainer-stop-child")==0)return stopChild();
  if(argc==3&&lstrcmpW(argv[1],L"--synthetic-appcontainer-child")==0){
    const auto port=parsePort(argv[2]);return port?child(port):95;
  }
  if(argc!=1)return 2;
  try{
    HANDLE raw=nullptr;check(OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&raw)!=0,"own token");
    Handle original(raw);DWORD n=0;GetTokenInformation(original.h,TokenUser,nullptr,0,&n);
    check(n>0&&n<=65536,"user SID size");std::vector<BYTE> user(n);
    check(GetTokenInformation(original.h,TokenUser,user.data(),n,&n)!=0,"own user SID");
    const auto base=L"D:P(A;;FA;;;"+sidText(reinterpret_cast<TOKEN_USER*>(user.data())->User.Sid)+L")";
    GUID id{};check(SUCCEEDED(CoCreateGuid(&id)),"unique fixture ID");
    wchar_t guid[64]{};check(StringFromGUID2(id,guid,64)>0,"format fixture ID");
    std::wstring unique(guid);
    unique=unique.substr(1,unique.size()-2);
    Profile profile;profile.name=L"Evercraft.Saban.CI."+unique;profile.create();
    const auto package=sidText(profile.sid);
    const auto grantRX=L"(A;;FRFX;;;"+package+L")";
    const auto grantRW=L"(A;;FRFW;;;"+package+L")";
    const std::wstring low=L"S:(ML;;NW;;;LW)";
    wchar_t temp[32768]{};n=GetTempPathW(32768,temp);
    check(n>0&&n<32768,"fixture temp directory");
    Fixture f;f.dir=std::wstring(temp)+L"saban-ac-"+unique;
    f.exe=f.dir+L"\\fixture.exe";f.shared=f.dir+L"\\shared.txt";f.protectedFile=f.dir+L"\\protected.txt";f.extra=f.dir+L"\\unapproved.txt";
    auto dirSd=descriptor(base+grantRX);Local dirMem{dirSd};SECURITY_ATTRIBUTES dirSa{sizeof(dirSa),dirSd,FALSE};
    check(CreateDirectoryW(f.dir.c_str(),&dirSa)!=0,"create new fixture directory");f.madeDir=true;
    // Both synthetic files receive the same low-integrity label; only shared
    // receives the package SID grant, so denial tests the discretionary boundary.
    makeFile(f.shared,base+grantRW+low,f.madeShared);
    makeFile(f.protectedFile,base+low,f.madeProtected);
    check(readMarker(f.shared.c_str(),'S')&&readMarker(f.protectedFile.c_str(),'S'),"supervisor positive reads");
    storagePositiveControl(f);
    wchar_t self[32768]{};n=GetModuleFileNameW(nullptr,self,32768);
    check(n>0&&n<32768,"own executable");
    check(CopyFileW(self,f.exe.c_str(),TRUE)!=0,"copy fixed disposable executable");f.madeExe=true;
    auto exeSd=descriptor(base+grantRX);Local exeMem{exeSd};
    check(SetFileSecurityW(f.exe.c_str(),DACL_SECURITY_INFORMATION|PROTECTED_DACL_SECURITY_INFORMATION,exeSd)!=0,"disposable image ACL");
    SECURITY_CAPABILITIES caps{};caps.AppContainerSid=profile.sid;
    caps.Capabilities=nullptr;caps.CapabilityCount=0;
    Attributes attributes;attributes.init(caps);
    STARTUPINFOEXW si{};si.StartupInfo.cb=sizeof(si);si.lpAttributeList=attributes.list;
    wchar_t windows[32768]{};n=GetWindowsDirectoryW(windows,32768);
    check(n>0&&n<32768,"OS path");
    // AppContainer creation needs LOCALAPPDATA to locate its package profile.
    // Supply only this fixed path variable and the two existing OS variables.
    // Windows may redirect LOCALAPPDATA/TEMP/TMP into the package profile;
    // never inherit or log the full caller environment, or grant new ACLs.
    wchar_t localAppData[32768]{};
    const DWORD localLength=GetEnvironmentVariableW(L"LOCALAPPDATA",localAppData,32768);
    check(localLength>0&&localLength<32768,"required LOCALAPPDATA unavailable");
    std::wstring env=L"LOCALAPPDATA="+std::wstring(localAppData);env.push_back(L'\0');
    env+=L"SystemRoot="+std::wstring(windows);env.push_back(L'\0');
    env+=L"windir="+std::wstring(windows);env.push_back(L'\0');env.push_back(L'\0');
    std::cout<<R"({"schema":"evercraft.saban.windows-appcontainer-launch-observation.v1","localappdata_supplied":true,"full_parent_environment_inherited":false,"requested_capabilities":0,"execution_authorized":false})"<<std::endl;
    Handle job(CreateJobObjectW(nullptr,nullptr));check(job.h!=nullptr,"create owned job");
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
    limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    limits.BasicLimitInformation.ActiveProcessLimit=1;limits.JobMemoryLimit=256ull*1024*1024;
    check(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&limits,sizeof(limits))!=0,"set owned job limits");
    observeLoopbackExemption(profile.sid,false);
    Listener listener;listener.positive();
    std::wstring cmd=L"\""+f.exe+L"\" --synthetic-appcontainer-child "+std::to_wstring(listener.port);
    DWORD childExit=0;
    PROCESS_INFORMATION pi{};
    check(CreateProcessW(f.exe.c_str(),cmd.data(),nullptr,nullptr,FALSE,EXTENDED_STARTUPINFO_PRESENT|
      CREATE_SUSPENDED|CREATE_NO_WINDOW|CREATE_UNICODE_ENVIRONMENT,env.data(),f.dir.c_str(),&si.StartupInfo,&pi)!=0,"create suspended AppContainer");
    {
      Handle process(pi.hProcess),thread(pi.hThread);
      try{
        check(AssignProcessToJobObject(job.h,process.h)!=0,"assign owned job");
        BOOL member=FALSE;check(IsProcessInJob(process.h,job.h,&member)!=0&&member,"job membership");
        HANDLE childRaw=nullptr;check(OpenProcessToken(process.h,TOKEN_QUERY,&childRaw)!=0,"read child token");
        {Handle token(childRaw);check(containerToken(token.h,profile.sid),"exact AppContainer SID and zero capabilities");}
        check(ResumeThread(thread.h)!=static_cast<DWORD>(-1),"resume fixed child");
        const DWORD wait=WaitForSingleObject(process.h,10000);
        if(wait!=WAIT_OBJECT_0)throw std::runtime_error("AppContainer child wait status "+std::to_string(wait));
        check(GetExitCodeProcess(process.h,&childExit)!=0,"child exit");
        std::cout<<"{\"schema\":\"evercraft.saban.windows-loopback-child-observation.v1\",\"exit_code\":"<<childExit
          <<",\"explicit_access_denial\":"<<(childExit==0?"true":"false")
          <<",\"connect_timed_out\":"<<(childExit==112?"true":"false")
          <<",\"winsock_stage\":"<<(childExit>>16)<<",\"winsock_error\":"
          <<((childExit>>16)>=1&&(childExit>>16)<=6?std::to_string(childExit&0xffff):"null")
          <<",\"execution_authorized\":false}"<<std::endl;
        bool empty=false;
        for(int i=0;i<50;++i){JOBOBJECT_BASIC_ACCOUNTING_INFORMATION state{};
          check(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&state,sizeof(state),nullptr)!=0,"job accounting");
          if(state.ActiveProcesses==0){empty=true;break;}Sleep(20);}
        check(empty,"job remains populated");
      }catch(...){
        if(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT){TerminateProcess(process.h,78);WaitForSingleObject(process.h,5000);}
        throw;
      }
    }
    observeLoopbackExemption(profile.sid,true);
    const bool unexpected=readable(listener.socket.s,0);
    // Do not consume or mistake an unexpected child connection for the control.
    if(!unexpected)listener.positive();
    const bool markers=readMarker(f.shared.c_str(),'T')&&readMarker(f.protectedFile.c_str(),'S');
    const bool extraAbsent=absent(f.extra.c_str());
    if(extraAbsent)storagePositiveControl(f);
    std::exception_ptr stopFailure;
    if(markers&&extraAbsent&&!unexpected){
      try{proveCloseStop(f,profile.sid,env);}
      catch(...){stopFailure=std::current_exception();}
    }
    f.clean();profile.clean();
    std::cout<<"{\"schema\":\"evercraft.saban.windows-loopback-supervisor-observation.v1\",\"unexpected_connection_observed\":"
      <<(unexpected?"true":"false")<<",\"post_control_passed\":"<<(!unexpected?"true":"false")
      <<",\"synthetic_markers_verified\":"<<(markers?"true":"false")
      <<",\"fixture_cleanup_confirmed\":true,\"execution_authorized\":false}"<<std::endl;
    check(markers,"supervisor marker verification");
    const bool reachedNetwork=childExit==0||childExit==110||childExit==111||childExit==112||
      ((childExit>>16)>=1&&(childExit>>16)<=6);
    if(reachedNetwork||childExit==96||childExit==97)std::cout<<R"({"schema":"evercraft.saban.windows-appcontainer-file-observation.v1","synthetic_only":true,"file_checks_completed":true,"protected_marker_unchanged":true,"fixtures_and_profile_removed":true,"network_isolation_proven":false,"execution_authorized":false})"<<std::endl;
    if(reachedNetwork&&extraAbsent)std::cout<<R"({"schema":"evercraft.saban.windows-appcontainer-storage-access-observation.v1","synthetic_only":true,"unapproved_file_creation_explicitly_denied":true,"shared_file_delete_access_explicitly_denied":true,"supervisor_storage_controls_passed_before_and_after":true,"unexpected_file_absent":true,"fixtures_and_profile_removed":true,"hard_storage_quota_proven":false,"execution_authorized":false})"<<std::endl;
    check(extraAbsent,"unexpected synthetic file creation");
    check(!unexpected,"unexpected AppContainer connection");
    if(stopFailure)std::rethrow_exception(stopFailure);
    if(childExit!=0)throw std::runtime_error("AppContainer child HOLD exit "+std::to_string(childExit));
    std::cout<<R"({"schema":"evercraft.saban.windows-appcontainer-canary.v1","synthetic_only":true,"exact_package_sid_observed":true,"zero_token_capabilities_observed":true,"shared_file_read_write_verified":true,"protected_file_read_write_denied":true,"protected_marker_unchanged":true,"owned_job_empty":true,"fixtures_and_profile_removed":true,"synthetic_unapproved_creation_denied":true,"synthetic_shared_delete_access_denied":true,"hard_storage_quota_proven":false,"exact_fixture_loopback_exemption_absent_before_and_after":true,"fixed_ipv4_loopback_connect_access_denied":true,"supervisor_loopback_positive_controls_passed":true,"no_unexpected_connection_observed":true,"network_isolation_proven":false,"arbitrary_workload_isolated":false,"partner_host_attested":false,"execution_authorized":false})"<<std::endl;
    return 0;
  }catch(const std::exception& e){std::cerr<<"APPCONTAINER_HOLD: "<<e.what()<<std::endl;return 1;}
}
