// Fixed CI-only executable. No COM, UI, user environment, or arbitrary input.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
static bool probe(const wchar_t* path,DWORD access,DWORD* error){
  HANDLE h=CreateFileW(path,access,FILE_SHARE_READ|FILE_SHARE_WRITE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
  if(h==INVALID_HANDLE_VALUE){*error=GetLastError();return false;}
  CloseHandle(h);*error=ERROR_SUCCESS;return true;
}
int wmain(int argc,wchar_t** argv){
  const bool positive=argc==2&&lstrcmpW(argv[1],L"--fixture-positive-control")==0;
  if(argc!=1&&!positive)return 97;
  HANDLE token=nullptr;
  if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token))return 92;
  TOKEN_TYPE type{};DWORD count=0;
  const bool primary=GetTokenInformation(token,TokenType,&type,sizeof(type),&count)&&type==TokenPrimary;
  const bool restricted=IsTokenRestricted(token)!=0;
  CloseHandle(token);
  if(!primary||restricted==positive)return 93;
  if(!RevertToSelf())return 94;
  DWORD error=0;
  if(!probe(L"shared.txt",FILE_READ_DATA,&error)||!probe(L"shared.txt",FILE_WRITE_DATA,&error))return 95;
  if(positive){
    return probe(L"protected.txt",FILE_READ_DATA,&error)&&probe(L"protected.txt",FILE_WRITE_DATA,&error)?0:99;
  }
  if(probe(L"protected.txt",FILE_READ_DATA,&error)||error!=ERROR_ACCESS_DENIED)return 96;
  if(probe(L"protected.txt",FILE_WRITE_DATA,&error)||error!=ERROR_ACCESS_DENIED)return 96;
  return 0;
}
