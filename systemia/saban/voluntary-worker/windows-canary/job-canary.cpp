// Synthetic Windows kernel Job Object canary only. No external executable,
// host inventory, credentials, networking, arbitrary workload, or installation.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <iostream>
#include <string>
#include <stdexcept>
#include <thread>
#include <vector>
#include <cstdint>

struct Handle {
  HANDLE h=nullptr;
  explicit Handle(HANDLE value=nullptr):h(value){}
  Handle(const Handle&)=delete;
  Handle& operator=(const Handle&)=delete;
  ~Handle(){if(h&&h!=INVALID_HANDLE_VALUE)CloseHandle(h);}
};
static void require(bool ok,const char* msg){
  if(!ok)throw std::runtime_error(std::string(msg)+": "+std::to_string(GetLastError()));
}
static constexpr SIZE_T probeBytes=272ull*1024*1024;
static bool waitEmpty(HANDLE job){
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION state{};
  for(int i=0;i<50;++i){
    require(QueryInformationJobObject(job,JobObjectBasicAccountingInformation,&state,sizeof(state),nullptr)!=0,"empty job accounting");
    if(state.ActiveProcesses==0)return true;
    Sleep(20);
  }
  return false;
}
// Fixed 3-second CPU workload, at most eight threads. No data or I/O.
static int cpuChild(){
  const DWORD count=GetActiveProcessorCount(ALL_PROCESSOR_GROUPS);
  if(count<1||count>8)return 84;
  const ULONGLONG deadline=GetTickCount64()+3000;
  std::vector<std::thread> threads;
  for(DWORD i=0;i<count;++i){
    threads.emplace_back([deadline,i](){
      volatile std::uint64_t x=static_cast<std::uint64_t>(i)+1;
      while(GetTickCount64()<deadline){
        for(int j=0;j<1024;++j)x=x*6364136223846793005ULL+1;
      }
    });
  }
  for(auto& thread:threads)thread.join();
  return 0;
}
static ULONGLONG ticks(FILETIME value){
  ULARGE_INTEGER v{};v.LowPart=value.dwLowDateTime;v.HighPart=value.dwHighDateTime;
  return v.QuadPart;
}
struct CpuSample{double cpuMs;ULONGLONG wallMs;};
static CpuSample sampleCpu(const wchar_t* self,HANDLE job){
  std::wstring cmd=L"\""+std::wstring(self)+L"\" --synthetic-cpu-probe";
  STARTUPINFOW si{};si.cb=sizeof(si);
  PROCESS_INFORMATION pi{};
  require(CreateProcessW(self,cmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED|CREATE_NO_WINDOW,
    nullptr,nullptr,&si,&pi)!=0,"create fixed CPU probe");
  Handle process(pi.hProcess),thread(pi.hThread);
  try{
    if(job){
      require(AssignProcessToJobObject(job,process.h)!=0,"assign capped CPU probe");
      BOOL member=FALSE;
      require(IsProcessInJob(process.h,job,&member)!=0&&member,"CPU probe membership");
    }
    const auto start=GetTickCount64();
    require(ResumeThread(thread.h)!=static_cast<DWORD>(-1),"resume CPU probe");
    require(WaitForSingleObject(process.h,8000)==WAIT_OBJECT_0,"CPU probe timeout");
    const auto elapsed=GetTickCount64()-start;
    DWORD code=0;
    require(GetExitCodeProcess(process.h,&code)!=0&&code==0,"CPU probe failed");
    FILETIME creation{},exit{},kernel{},user{};
    require(GetProcessTimes(process.h,&creation,&exit,&kernel,&user)!=0,"CPU time readback");
    require(elapsed>=2500&&elapsed<=8000,"CPU observation window invalid");
    if(job)require(waitEmpty(job),"CPU probe cleanup incomplete");
    return {static_cast<double>(ticks(kernel)+ticks(user))/10000.0,elapsed};
  }catch(...){
    if(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT){
      TerminateProcess(process.h,78);WaitForSingleObject(process.h,5000);
    }
    throw;
  }
}
// Separate two-process synthetic job: child membership is inherited, never
// obtained by searching unrelated host processes. Only the owned job is stopped.
static int treeChild(){
  wchar_t self[32768]{};
  const DWORD n=GetModuleFileNameW(nullptr,self,32768);
  if(n==0||n>=32768)return 85;
  std::wstring cmd=L"\""+std::wstring(self)+L"\" --synthetic-child";
  STARTUPINFOW si{};si.cb=sizeof(si);
  PROCESS_INFORMATION pi{};
  if(!CreateProcessW(self,cmd.data(),nullptr,nullptr,FALSE,CREATE_NO_WINDOW,
    nullptr,nullptr,&si,&pi))return 86;
  Handle child(pi.hProcess),thread(pi.hThread);
  Sleep(15000);
  return 0;
}
static void proveTreeStop(const wchar_t* self){
  Handle port(CreateIoCompletionPort(INVALID_HANDLE_VALUE,nullptr,0,1));
  require(port.h!=nullptr,"create dedicated tree notification port");
  Handle job(CreateJobObjectW(nullptr,nullptr));
  require(job.h!=nullptr,"create fixed tree job");
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|
    JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  limits.BasicLimitInformation.ActiveProcessLimit=2;
  limits.JobMemoryLimit=256ull*1024*1024;
  require(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&limits,sizeof(limits))!=0,"set tree limits");
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION readback{};
  require(QueryInformationJobObject(job.h,JobObjectExtendedLimitInformation,&readback,sizeof(readback),nullptr)!=0&&
    readback.BasicLimitInformation.LimitFlags==limits.BasicLimitInformation.LimitFlags&&
    readback.BasicLimitInformation.ActiveProcessLimit==2&&readback.JobMemoryLimit==limits.JobMemoryLimit,"tree limit readback");
  JOBOBJECT_ASSOCIATE_COMPLETION_PORT association{};
  association.CompletionKey=job.h;
  association.CompletionPort=port.h;
  require(SetInformationJobObject(job.h,JobObjectAssociateCompletionPortInformation,&association,sizeof(association))!=0,"associate tree notification port");
  std::wstring cmd=L"\""+std::wstring(self)+L"\" --synthetic-tree-parent";
  STARTUPINFOW si{};si.cb=sizeof(si);
  PROCESS_INFORMATION pi{};
  require(CreateProcessW(self,cmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED|CREATE_NO_WINDOW,
    nullptr,nullptr,&si,&pi)!=0,"create fixed tree root");
  Handle parent(pi.hProcess),thread(pi.hThread);
  try{
    require(AssignProcessToJobObject(job.h,parent.h)!=0,"assign fixed tree root");
    BOOL member=FALSE;
    require(IsProcessInJob(parent.h,job.h,&member)!=0&&member,"tree root membership");
    require(ResumeThread(thread.h)!=static_cast<DWORD>(-1),"resume tree root");
    // Notifications identify candidates only; delivery is not guaranteed.
    // Missing notifications are HOLD, not evidence of absence. Confirm live
    // membership and accounting independently using the owned job handle.
    DWORD childId=0;
    bool rootNotified=false;
    const auto deadline=GetTickCount64()+3000;
    while(GetTickCount64()<deadline&&(!rootNotified||childId==0)){
      require(WaitForSingleObject(parent.h,0)==WAIT_TIMEOUT,"tree root exited before observation");
      DWORD message=0;ULONG_PTR key=0;LPOVERLAPPED payload=nullptr;
      if(!GetQueuedCompletionStatus(port.h,&message,&key,&payload,50)){
        require(GetLastError()==WAIT_TIMEOUT,"tree notification query failed");
        continue;
      }
      require(key==reinterpret_cast<ULONG_PTR>(job.h),"unexpected notification source");
      if(message==JOB_OBJECT_MSG_NEW_PROCESS){
        const auto id=reinterpret_cast<ULONG_PTR>(payload);
        require(id>0&&id<=MAXDWORD,"invalid job notification identity");
        if(id==pi.dwProcessId)rootNotified=true;
        else{
          require(childId==0||childId==id,"unexpected third job member");
          childId=static_cast<DWORD>(id);
        }
      }
    }
    require(rootNotified,"root job notification missing");
    require(childId!=0,"live descendant not observed");
    // Pin exact process handles and verify job membership before accepting evidence.
    Handle child(OpenProcess(SYNCHRONIZE|PROCESS_QUERY_INFORMATION,FALSE,childId));
    require(child.h!=nullptr,"open observed job member");
    BOOL childMember=FALSE;
    require(GetProcessId(child.h)==childId&&IsProcessInJob(child.h,job.h,&childMember)!=0&&childMember,"descendant membership mismatch");
    require(WaitForSingleObject(parent.h,0)==WAIT_TIMEOUT&&WaitForSingleObject(child.h,0)==WAIT_TIMEOUT,"tree not live");
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION live{};
    require(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&live,sizeof(live),nullptr)!=0&&
      live.ActiveProcesses==2,"tree active process accounting mismatch");
    require(TerminateJobObject(job.h,79)!=0,"terminate owned tree job");
    require(WaitForSingleObject(parent.h,5000)==WAIT_OBJECT_0&&WaitForSingleObject(child.h,5000)==WAIT_OBJECT_0,"tree termination incomplete");
    DWORD parentExit=0,childExit=0;
    require(GetExitCodeProcess(parent.h,&parentExit)!=0&&GetExitCodeProcess(child.h,&childExit)!=0&&
      parentExit==79&&childExit==79,"tree exit codes not confirmed");
    require(waitEmpty(job.h),"tree job remains populated");
    std::cout<<R"({"schema":"evercraft.saban.windows-tree-stop-canary.v1","synthetic_only":true,"live_root_and_inherited_job_member_observed":true,"job_scoped_notifications_observed":true,"pre_stop_active_processes":2,"both_exact_handles_signaled":true,"both_exit_codes_matched":true,"post_stop_active_processes":0,"partner_host_attested":false,"execution_authorized":false})"<<std::endl;
  }catch(...){
    // If assignment failed, only the root created above can need direct cleanup.
    TerminateJobObject(job.h,78);
    if(WaitForSingleObject(parent.h,0)==WAIT_TIMEOUT){
      TerminateProcess(parent.h,78);WaitForSingleObject(parent.h,5000);
    }
    throw;
  }
}
int wmain(int argc,wchar_t** argv){
  // The sole child is this same binary. It does no I/O and has a finite lifetime.
  if(argc==2&&std::wstring(argv[1])==L"--synthetic-child"){Sleep(15000);return 0;}
  if(argc==2&&std::wstring(argv[1])==L"--synthetic-memory-probe"){
    void* small=VirtualAlloc(nullptr,1024*1024,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);
    if(!small)return 80;
    if(!VirtualFree(small,0,MEM_RELEASE))return 80;
    void* large=VirtualAlloc(nullptr,probeBytes,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);
    if(large){VirtualFree(large,0,MEM_RELEASE);return 82;}
    // Refusal alone is not enough: the supervisor also tests a positive control.
    return GetLastError()!=ERROR_SUCCESS?81:83;
  }
  if(argc==2&&std::wstring(argv[1])==L"--synthetic-cpu-probe")return cpuChild();
  if(argc==2&&std::wstring(argv[1])==L"--synthetic-tree-parent")return treeChild();
  if(argc!=1)return 2;
  try{
    constexpr SIZE_T memory=256ull*1024*1024;
    constexpr DWORD flags=JOB_OBJECT_LIMIT_ACTIVE_PROCESS|JOB_OBJECT_LIMIT_JOB_MEMORY|JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    Handle job(CreateJobObjectW(nullptr,nullptr));
    require(job.h!=nullptr,"create unnamed job");
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION requested{};
    requested.BasicLimitInformation.LimitFlags=flags;
    requested.BasicLimitInformation.ActiveProcessLimit=1;
    requested.JobMemoryLimit=memory;
    require(SetInformationJobObject(job.h,JobObjectExtendedLimitInformation,&requested,sizeof(requested))!=0,"set limits");
    JOBOBJECT_CPU_RATE_CONTROL_INFORMATION cpu{};
    cpu.ControlFlags=JOB_OBJECT_CPU_RATE_CONTROL_ENABLE|JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP;
    cpu.CpuRate=2500; // 25% of available processor cycles, NOT 250 millicores.
    require(SetInformationJobObject(job.h,JobObjectCpuRateControlInformation,&cpu,sizeof(cpu))!=0,"set cpu cap");
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION measured{};
    require(QueryInformationJobObject(job.h,JobObjectExtendedLimitInformation,&measured,sizeof(measured),nullptr)!=0,"read limits");
    require(measured.BasicLimitInformation.LimitFlags==flags&&
      measured.BasicLimitInformation.ActiveProcessLimit==1&&measured.JobMemoryLimit==memory,"limit mismatch");
    JOBOBJECT_CPU_RATE_CONTROL_INFORMATION measuredCpu{};
    require(QueryInformationJobObject(job.h,JobObjectCpuRateControlInformation,&measuredCpu,sizeof(measuredCpu),nullptr)!=0,"read cpu cap");
    require(measuredCpu.ControlFlags==cpu.ControlFlags&&measuredCpu.CpuRate==cpu.CpuRate,"cpu cap mismatch");
    wchar_t self[32768]{};
    DWORD n=GetModuleFileNameW(nullptr,self,32768);
    require(n>0&&n<32768,"own executable path");
    // Bounded positive control outside our new job, no memory pages touched.
    void* baseline=VirtualAlloc(nullptr,probeBytes,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);
    require(baseline!=nullptr,"positive commitment control unavailable");
    require(VirtualFree(baseline,0,MEM_RELEASE)!=0,"release positive control");
    {
      std::wstring probeCmd=L"\""+std::wstring(self)+L"\" --synthetic-memory-probe";
      STARTUPINFOW probeSi{};probeSi.cb=sizeof(probeSi);
      PROCESS_INFORMATION probePi{};
      require(CreateProcessW(self,probeCmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED|CREATE_NO_WINDOW,
        nullptr,nullptr,&probeSi,&probePi)!=0,"create suspended memory probe");
      Handle probeProcess(probePi.hProcess),probeThread(probePi.hThread);
      try{
        require(AssignProcessToJobObject(job.h,probeProcess.h)!=0,"assign memory probe");
        BOOL probeMember=FALSE;
        require(IsProcessInJob(probeProcess.h,job.h,&probeMember)!=0&&probeMember,"memory probe membership");
        require(ResumeThread(probeThread.h)!=static_cast<DWORD>(-1),"resume memory probe");
        require(WaitForSingleObject(probeProcess.h,5000)==WAIT_OBJECT_0,"memory probe timeout");
        DWORD result=0;
        require(GetExitCodeProcess(probeProcess.h,&result)!=0&&result==81,"memory limit refusal not established");
        require(waitEmpty(job.h),"memory probe cleanup incomplete");
      }catch(...){
        if(WaitForSingleObject(probeProcess.h,0)==WAIT_TIMEOUT){
          TerminateProcess(probeProcess.h,78);WaitForSingleObject(probeProcess.h,5000);
        }
        throw;
      }
    }
    const DWORD cpuCount=GetActiveProcessorCount(ALL_PROCESSOR_GROUPS);
    require(cpuCount>=1&&cpuCount<=8,"CPU fixture processor count outside bounded range");
    const auto uncapped=sampleCpu(self,nullptr);
    const auto capped=sampleCpu(self,job.h);
    // GetProcessTimes sums scheduled CPU time, not actual processor cycles.
    // Parent CI quotas can affect both runs; weak positive control is HOLD.
    const double baselineRatio=uncapped.cpuMs/(static_cast<double>(uncapped.wallMs)*cpuCount);
    const double cappedRatio=capped.cpuMs/(static_cast<double>(capped.wallMs)*cpuCount);
    std::cout<<"{\"schema\":\"evercraft.saban.windows-cpu-observation.v1\",\"logical_processors\":"<<cpuCount
      <<",\"baseline_cpu_ms\":"<<uncapped.cpuMs<<",\"baseline_wall_ms\":"<<uncapped.wallMs
      <<",\"capped_cpu_ms\":"<<capped.cpuMs<<",\"capped_wall_ms\":"<<capped.wallMs
      <<",\"baseline_ratio\":"<<baselineRatio<<",\"capped_ratio\":"<<cappedRatio<<"}"<<std::endl;
    require(baselineRatio>=0.55,"CPU positive control inconclusive");
    require(cappedRatio>0.0&&cappedRatio<=0.40&&cappedRatio<=baselineRatio*0.70,
      "CPU cap comparative effect inconclusive");
    std::wstring cmd=L"\""+std::wstring(self)+L"\" --synthetic-child";
    STARTUPINFOW si{};si.cb=sizeof(si);
    PROCESS_INFORMATION pi{};
    // No code in the fixed child runs until assignment and membership checks.
    require(CreateProcessW(self,cmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED|CREATE_NO_WINDOW,
      nullptr,nullptr,&si,&pi)!=0,"create suspended synthetic child");
    Handle process(pi.hProcess),thread(pi.hThread);
    try{
      require(AssignProcessToJobObject(job.h,process.h)!=0,"assign fixed child");
      BOOL member=FALSE;
      require(IsProcessInJob(process.h,job.h,&member)!=0&&member,"verify membership");
      require(ResumeThread(thread.h)!=static_cast<DWORD>(-1),"resume fixed child");
      require(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT,"child not live");
      JOBOBJECT_BASIC_ACCOUNTING_INFORMATION before{};
      require(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&before,sizeof(before),nullptr)!=0&&before.ActiveProcesses==1,"active job readback");
      // A second fixed child is never resumed, whether assignment succeeds or fails.
      {
        std::wstring secondCmd=L"\""+std::wstring(self)+L"\" --synthetic-child";
        STARTUPINFOW secondSi{};secondSi.cb=sizeof(secondSi);
        PROCESS_INFORMATION secondPi{};
        require(CreateProcessW(self,secondCmd.data(),nullptr,nullptr,FALSE,CREATE_SUSPENDED|CREATE_NO_WINDOW,
          nullptr,nullptr,&secondSi,&secondPi)!=0,"create second suspended child");
        Handle secondProcess(secondPi.hProcess),secondThread(secondPi.hThread);
        const BOOL assigned=AssignProcessToJobObject(job.h,secondProcess.h);
        const DWORD assignmentError=GetLastError();
        // Assignment can itself terminate a process when the active limit is exceeded.
        if(WaitForSingleObject(secondProcess.h,0)==WAIT_TIMEOUT)
          TerminateProcess(secondProcess.h,78);
        require(WaitForSingleObject(secondProcess.h,5000)==WAIT_OBJECT_0,"second child cleanup incomplete");
        require(!assigned&&assignmentError!=ERROR_SUCCESS,"second child assignment not refused");
        require(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&before,sizeof(before),nullptr)!=0&&before.ActiveProcesses==1,"original membership count changed");
      }
      require(TerminateJobObject(job.h,77)!=0,"terminate exact owned job");
      require(WaitForSingleObject(process.h,5000)==WAIT_OBJECT_0,"child termination timeout");
      DWORD exitCode=0;
      require(GetExitCodeProcess(process.h,&exitCode)!=0&&exitCode==77,"unexpected child exit");
      // Accounting may lag process exit briefly. Bounded readback, never infer cleanup.
      JOBOBJECT_BASIC_ACCOUNTING_INFORMATION after{};
      bool empty=false;
      for(int i=0;i<50;++i){
        require(QueryInformationJobObject(job.h,JobObjectBasicAccountingInformation,&after,sizeof(after),nullptr)!=0,"post-stop accounting");
        if(after.ActiveProcesses==0){empty=true;break;}
        Sleep(20);
      }
      require(empty,"job remains populated");
      proveTreeStop(self);
      std::cout << R"({"schema":"evercraft.saban.windows-job-canary.v1","synthetic_only":true,"kernel_limits_read_back":true,"cpu_rate_hundredths_percent":2500,"job_commit_limit_bytes":268435456,"active_process_limit":1,"fixed_child_member":true,"fixed_child_exit_confirmed":true,"post_stop_active_processes":0,"memory_commit_positive_control":true,"over_limit_commit_refused":true,"second_suspended_process_assignment_refused":true,"cpu_comparative_synthetic_throttling_observed":true,"cpu_exact_rate_enforcement_proven":false,"cpu_enforcement_under_load_proven":false,"resource_enforcement_under_load_proven":false,"fixed_synthetic_descendant_termination_observed":true,"descendant_termination_proven":false,"protected_data_isolation_proven":false,"network_isolation_proven":false,"storage_quota_proven":false,"partner_host_attested":false,"execution_authorized":false})" << std::endl;
      return 0;
    }catch(...){
      // Only this exact process handle was created by the canary.
      if(WaitForSingleObject(process.h,0)==WAIT_TIMEOUT){
        TerminateProcess(process.h,78);
        WaitForSingleObject(process.h,5000);
      }
      throw;
    }
  }catch(const std::exception& e){std::cerr<<"CANARY_HOLD: "<<e.what()<<std::endl;return 1;}
}
